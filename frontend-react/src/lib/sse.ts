export interface SSEEvent { event: string; data: string; id?: string; retry?: number }

export function createSSEParser(onEvent: (event: SSEEvent) => void): { feed(chunk: string): void; end(): void } {
  let buffer = ''
  let data: string[] = []
  let event = 'message'
  let id: string | undefined
  let retry: number | undefined
  const dispatch = () => {
    if (!data.length && !event && id === undefined && retry === undefined) return
    onEvent({ event: event || 'message', data: data.join('\n'), id, retry })
    data = []; event = 'message'; id = undefined; retry = undefined
  }
  return {
    feed(chunk) {
      buffer += chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
      let index: number
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index); buffer = buffer.slice(index + 1)
        if (line === '') { dispatch(); continue }
        if (line.startsWith(':')) continue
        const colon = line.indexOf(':')
        const field = colon < 0 ? line : line.slice(0, colon)
        let value = colon < 0 ? '' : line.slice(colon + 1)
        if (value.startsWith(' ')) value = value.slice(1)
        if (field === 'data') data.push(value)
        else if (field === 'event') event = value
        else if (field === 'id' && !value.includes('\0')) id = value
        else if (field === 'retry' && /^\d+$/.test(value)) retry = Number(value)
      }
    },
    end() { if (buffer) { const line = buffer; buffer = ''; if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, '')) } dispatch() },
  }
}

export async function readSSEBody(response: Response, onEvent: (event: SSEEvent) => void, signal?: AbortSignal): Promise<void> {
  if (!response.body) throw new Error('Streaming response body is unavailable')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  const parser = createSSEParser(onEvent)
  try {
    while (!signal?.aborted) {
      const { done, value } = await reader.read()
      if (done) { parser.feed(decoder.decode()); parser.end(); return }
      parser.feed(decoder.decode(value, { stream: true }))
    }
    throw new DOMException('Stream aborted', 'AbortError')
  } finally { await reader.cancel().catch(() => undefined); reader.releaseLock() }
}
