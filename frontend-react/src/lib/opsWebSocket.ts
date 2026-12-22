export interface ReconnectOptions { minDelay?: number; maxDelay?: number; factor?: number; jitter?: number; now?: () => number; random?: () => number }

export function reconnectDelay(attempt: number, options: ReconnectOptions = {}): number {
  const min = options.minDelay ?? 500
  const max = options.maxDelay ?? 30_000
  const factor = options.factor ?? 2
  const jitter = options.jitter ?? .2
  const base = Math.min(max, min * factor ** Math.max(0, attempt))
  return Math.round(base * (1 - jitter + (options.random?.() ?? .5) * jitter * 2))
}

export function isStale(lastMessageAt: number, now: number, threshold = 45_000): boolean {
  return !Number.isFinite(lastMessageAt) || lastMessageAt <= 0 || now - lastMessageAt > threshold
}

export class OpsWebSocket {
  private socket: WebSocket | null = null
  private attempt = 0
  private closed = false
  private timer: ReturnType<typeof setTimeout> | null = null
  constructor(private readonly url: () => string, private readonly onMessage: (data: unknown) => void, private readonly onState: (state: 'connecting' | 'open' | 'stale' | 'offline' | 'closed') => void, private readonly options: ReconnectOptions = {}) {}
  connect(): void {
    if (this.closed) return
    this.disposeSocket()
    this.onState(navigator.onLine ? 'connecting' : 'offline')
    if (!navigator.onLine) { this.schedule(); return }
    let socket: WebSocket
    try { socket = new WebSocket(this.url()) } catch { this.schedule(); return }
    this.socket = socket
    socket.onopen = () => { if (this.socket !== socket) return; this.attempt = 0; this.onState('open') }
    socket.onmessage = event => { if (this.socket !== socket || this.closed) return; try { this.onMessage(JSON.parse(String(event.data))) } catch { /* ignore malformed frames */ } }
    socket.onerror = () => { if (this.socket === socket) socket.close() }
    socket.onclose = () => { if (this.socket === socket) { this.socket = null; this.schedule() } }
  }
  private schedule(): void {
    if (this.closed || this.timer) return
    this.onState(navigator.onLine ? 'connecting' : 'offline')
    this.timer = setTimeout(() => { this.timer = null; this.connect() }, reconnectDelay(this.attempt++, this.options))
  }
  markStale(): void { if (!this.closed) this.onState('stale') }
  private disposeSocket(): void {
    const socket = this.socket
    this.socket = null
    if (socket) { socket.onopen = null; socket.onmessage = null; socket.onerror = null; socket.onclose = null; socket.close() }
  }
  close(): void { this.closed = true; if (this.timer) clearTimeout(this.timer); this.timer = null; this.disposeSocket(); this.onState('closed') }
}
