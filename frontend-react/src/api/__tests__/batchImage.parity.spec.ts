import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { imageFetch } = vi.hoisted(() => ({ imageFetch: vi.fn() }))
vi.mock('@/utils/adminSupportContext', () => ({
  supportImageFetch: (...args: unknown[]) => imageFetch(...args),
}))
vi.mock('@/api/client', () => ({
  buildGatewayUrl: (path: string) => `https://gateway.test${path}`,
  buildApiUrl: (path: string) => `https://api.test${path}`,
}))

import {
  cancelBatchImageJob,
  deleteBatchImageJobRecord,
  downloadBatchImageZip,
  getBatchImageItemContent,
  getBatchImageJob,
  listBatchImageItems,
  listBatchImageJobs,
  listBatchImageModels,
  saveBlob,
  submitBatchImageJob,
} from '../batchImage'

const job = { id: 'job-1', object: 'batch', status: 'queued' }
const payload = {
  model: 'gemini-test',
  task_name: 'portraits',
  items: [{ custom_id: 'one', prompt: 'A portrait', output_count: 2 }],
}

function response(status = 200, body: unknown = job) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'request-42' },
  })
}

describe('batch image API', () => {
  beforeEach(() => {
    imageFetch.mockReset()
    imageFetch.mockResolvedValue(response())
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  // Success: exact endpoint/auth/body. Failure: one attempt and structured errors.
  // Boundary: defaults, omitted filters and encoded path/query values.
  // Side effects: payloads stay unchanged and failures never parse a success body.
  it('submits the complete payload with idempotency and bearer auth without mutating it', async () => {
    const snapshot = structuredClone(payload)
    await expect(submitBatchImageJob('secret-key', payload, 'confirmation-1')).resolves.toEqual(job)

    expect(imageFetch).toHaveBeenCalledTimes(1)
    const [path, key, init] = imageFetch.mock.calls[0]
    expect(path).toBe('/v1/images/batches')
    expect(key).toBe('secret-key')
    expect(init).toEqual({
      method: 'POST',
      headers: {
        Authorization: 'Bearer secret-key',
        'Content-Type': 'application/json',
        'Idempotency-Key': 'confirmation-1',
      },
      body: JSON.stringify(snapshot),
    })
    expect(payload).toEqual(snapshot)
  })

  it.each([
    ['get', () => getBatchImageJob('key', 'batch/a b?'), '/v1/images/batches/batch%2Fa%20b%3F', undefined],
    ['models', () => listBatchImageModels('key'), '/v1/images/batches/models', undefined],
    ['items without filter', () => listBatchImageItems('key', 'batch/a b?'), '/v1/images/batches/batch%2Fa%20b%3F/items', undefined],
    ['items with filter', () => listBatchImageItems('key', 'batch-1', 'failed & retry'), '/v1/images/batches/batch-1/items?status=failed%20%26%20retry', undefined],
    ['cancel', () => cancelBatchImageJob('key', 'batch/a b?'), '/v1/images/batches/batch%2Fa%20b%3F/cancel', 'POST'],
    ['delete', () => deleteBatchImageJobRecord('key', 'batch/a b?'), '/v1/images/batches/batch%2Fa%20b%3F', 'DELETE'],
  ] as const)('%s uses the encoded resource and correct method', async (_name, call, path, method) => {
    imageFetch.mockResolvedValueOnce(response(200, _name === 'delete' ? null : job))
    await call()
    expect(imageFetch).toHaveBeenCalledTimes(1)
    expect(imageFetch.mock.calls[0][0]).toBe(path)
    expect(imageFetch.mock.calls[0][2].method).toBe(method)
    expect(imageFetch.mock.calls[0][2].headers).toEqual({ Authorization: 'Bearer key' })
  })

  it('supports numeric list limits and serializes every optional filter with a default limit', async () => {
    imageFetch.mockImplementation(async () => response())
    await listBatchImageJobs('key', 7)
    await listBatchImageJobs('key', {
      limit: 0,
      cursor: 'next/a+b',
      status: 'running now',
      taskName: 'A & B',
      downloaded: 'false',
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
    })
    await listBatchImageJobs('key', { status: '', cursor: '', downloaded: '' })

    expect(imageFetch.mock.calls.map(call => call[0])).toEqual([
      '/v1/images/batches?limit=7',
      '/v1/images/batches?limit=20&cursor=next%2Fa%2Bb&status=running+now&task_name=A+%26+B&downloaded=false&from=2026-01-01T00%3A00%3A00Z&to=2026-01-02T00%3A00%3A00Z',
      '/v1/images/batches?limit=20',
    ])
  })

  it('returns downloaded blobs and encodes item IDs and image indexes', async () => {
    const zip = new Blob(['zip'])
    const image = new Blob(['image'])
    imageFetch.mockResolvedValueOnce(new Response(zip)).mockResolvedValueOnce(new Response(image))

    await expect(downloadBatchImageZip('key', 'batch/1')).resolves.toEqual(zip)
    await expect(getBatchImageItemContent('key', 'batch/1', 'custom/a b', 2)).resolves.toEqual(image)
    await getBatchImageItemContent('key', 'batch/1', 'custom-2')

    expect(imageFetch.mock.calls.map(call => call[0])).toEqual([
      '/v1/images/batches/batch%2F1/download',
      '/v1/images/batches/batch%2F1/items/custom%2Fa%20b/content?image_index=2',
      '/v1/images/batches/batch%2F1/items/custom-2/content?image_index=0',
    ])
  })

  it.each([
    ['submit', () => submitBatchImageJob('key', payload, 'idem')],
    ['get', () => getBatchImageJob('key', 'batch-1')],
    ['list', () => listBatchImageJobs('key')],
    ['models', () => listBatchImageModels('key')],
    ['items', () => listBatchImageItems('key', 'batch-1')],
    ['cancel', () => cancelBatchImageJob('key', 'batch-1')],
    ['download', () => downloadBatchImageZip('key', 'batch-1')],
    ['content', () => getBatchImageItemContent('key', 'batch-1', 'one')],
    ['delete', () => deleteBatchImageJobRecord('key', 'batch-1')],
  ] as const)('%s exposes provider error code, HTTP status and request ID without retrying', async (_name, call) => {
    imageFetch.mockResolvedValueOnce(response(429, { error: { code: 'rate_limited', message: 'Slow down' } }))
    await expect(call()).rejects.toMatchObject({
      message: 'Slow down', code: 'rate_limited', status: 429, requestId: 'request-42',
    })
    expect(imageFetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    [{ message: 'Top-level failure' }, 'Top-level failure', 400],
    [{}, '', 502],
  ] as const)('uses available error message/status fallbacks for %j', async (body, message, status) => {
    imageFetch.mockResolvedValueOnce(response(status, body))
    await expect(listBatchImageJobs('key')).rejects.toMatchObject({ message, code: status, status, requestId: 'request-42' })
  })

  it('falls back to HTTP status for non-JSON failures and preserves network cancellation', async () => {
    imageFetch.mockResolvedValueOnce(new Response('not json', { status: 503, statusText: '' }))
    await expect(listBatchImageModels('key')).rejects.toMatchObject({ message: 'HTTP 503', code: 503, status: 503 })

    const aborted = new DOMException('Aborted', 'AbortError')
    imageFetch.mockRejectedValueOnce(aborted)
    await expect(getBatchImageJob('key', 'batch-1')).rejects.toBe(aborted)
    expect(imageFetch).toHaveBeenCalledTimes(2)
  })

  it('downloads through a temporary same-document anchor and revokes the object URL', () => {
    const createURL = vi.fn(() => 'blob:temporary')
    const revokeURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL: createURL, revokeObjectURL: revokeURL })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const blob = new Blob(['zip'])

    saveBlob(blob, 'my export.zip')

    expect(createURL).toHaveBeenCalledWith(blob)
    expect(click).toHaveBeenCalledTimes(1)
    expect(click.mock.instances[0]).toMatchObject({ href: 'blob:temporary', download: 'my export.zip' })
    expect(document.querySelectorAll('a')).toHaveLength(0)
    expect(revokeURL).toHaveBeenCalledWith('blob:temporary')
    expect(click.mock.invocationCallOrder[0]).toBeLessThan(revokeURL.mock.invocationCallOrder[0])
  })
})
