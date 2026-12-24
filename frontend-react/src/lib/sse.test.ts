import { describe, expect, it, vi } from 'vitest'
import { createSSEParser, readSSEBody, type SSEEvent } from './sse'

describe('POST SSE parser', () => {
  it('parses split UTF-8 chunks, multiline data, comments and event names', () => {
    const events: SSEEvent[] = []
    const parser = createSSEParser(event => events.push(event))
    parser.feed(': keepalive\r\nevent: progress\r\ndata: {"step":')
    parser.feed('1}\r\ndata: done\r\n\r\n')
    expect(events).toEqual([{ event: 'progress', data: '{"step":1}\ndone', id: undefined, retry: undefined }])
  })

  it('flushes a final event without a trailing blank line', () => {
    const events: SSEEvent[] = []
    const parser = createSSEParser(event => events.push(event)); parser.feed('id: 7\nretry: 1000\ndata: final'); parser.end()
    expect(events).toEqual([{ event: 'message', data: 'final', id: '7', retry: 1000 }])
  })

  it('cancels the reader and ignores events after abort', async () => {
    const cancel = vi.fn().mockResolvedValue(undefined)
    const response = { body: { getReader: () => ({ read: vi.fn().mockResolvedValue({ done: false, value: new TextEncoder().encode('data: one\n\n') }), cancel, releaseLock: vi.fn() }) } } as unknown as Response
    const controller = new AbortController()
    const events: SSEEvent[] = []
    await expect(readSSEBody(response, event => { events.push(event); controller.abort() }, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(events).toHaveLength(1)
    expect(cancel).toHaveBeenCalledTimes(1)
  })
})
