import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cancelBatchImageJob,
  deleteBatchImageJobRecord,
  downloadBatchImageZip,
  getBatchImageItemContent,
  getBatchImageJob,
  listBatchImageJobs,
  listBatchImageItems,
  listBatchImageModels,
  saveBlob,
  submitBatchImageJob,
} from '../batchImage'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function response(body: unknown = {}, ok = true, status = ok ? 200 : 400) {
  return { ok, status, statusText: ok ? 'OK' : 'Bad Request', headers: new Headers({ 'X-Request-Id': 'req-1' }), json: async () => body }
}

describe('batch image API contract', () => {
  it('submits a JSON payload with the selected key and idempotency declaration', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ id: 'batch-1' }))
    vi.stubGlobal('fetch', fetchMock)
    const payload = { model: 'gemini-3-flash-image', items: [{ custom_id: 'one', prompt: 'draw' }] }

    await expect(submitBatchImageJob('sk-selected', payload, 'idem-1')).resolves.toEqual({ id: 'batch-1' })
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3000/v1/images/batches', {
      method: 'POST',
      headers: { Authorization: 'Bearer sk-selected', 'Content-Type': 'application/json', 'Idempotency-Key': 'idem-1' },
      body: JSON.stringify(payload),
    })
  })

  it('encodes job and item identifiers and preserves item status filters', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ data: [] }))
    vi.stubGlobal('fetch', fetchMock)

    await getBatchImageJob('sk-selected', 'batch/a b')
    await listBatchImageItems('sk-selected', 'batch/a b', 'failed')
    await listBatchImageModels('sk-selected')
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'http://localhost:3000/v1/images/batches/batch%2Fa%20b',
      'http://localhost:3000/v1/images/batches/batch%2Fa%20b/items?status=failed',
      'http://localhost:3000/v1/images/batches/models',
    ])
    for (const [, options] of fetchMock.mock.calls) expect(options.headers).toEqual({ Authorization: 'Bearer sk-selected' })
  })

  it('serializes all supported list filters and the numeric compatibility overload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ data: [], has_more: false }))
    vi.stubGlobal('fetch', fetchMock)

    await listBatchImageJobs('sk-selected', {
      limit: 50, cursor: '100', status: 'running', taskName: 'night job', downloaded: 'false', from: '10', to: '20',
    })
    await listBatchImageJobs('sk-selected', 7)
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:3000/v1/images/batches?limit=50&cursor=100&status=running&task_name=night+job&downloaded=false&from=10&to=20')
    expect(fetchMock.mock.calls[1][0]).toBe('http://localhost:3000/v1/images/batches?limit=7')
  })

  it('cancels and deletes jobs through their declared methods', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ id: 'batch-1', status: 'cancelled' }))
      .mockResolvedValueOnce({ ok: true, status: 204 })
    vi.stubGlobal('fetch', fetchMock)

    await expect(cancelBatchImageJob('sk-selected', 'batch-1')).resolves.toMatchObject({ status: 'cancelled' })
    await expect(deleteBatchImageJobRecord('sk-selected', 'batch-1')).resolves.toBeUndefined()
    expect(fetchMock.mock.calls[0]).toEqual(['http://localhost:3000/v1/images/batches/batch-1/cancel', {
      method: 'POST', headers: { Authorization: 'Bearer sk-selected' },
    }])
    expect(fetchMock.mock.calls[1]).toEqual(['http://localhost:3000/v1/images/batches/batch-1', {
      method: 'DELETE', headers: { Authorization: 'Bearer sk-selected' },
    }])
  })

  it('returns ZIP and image-content blobs without leaking the key into the URL', async () => {
    const zip = new Blob(['zip'], { type: 'application/zip' })
    const image = new Blob(['image'], { type: 'image/png' })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, blob: async () => zip })
      .mockResolvedValueOnce({ ok: true, blob: async () => image })
    vi.stubGlobal('fetch', fetchMock)

    await expect(downloadBatchImageZip('sk-selected', 'batch-1')).resolves.toBe(zip)
    await expect(getBatchImageItemContent('sk-selected', 'batch-1', 'item/a', 2)).resolves.toBe(image)
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:3000/v1/images/batches/batch-1/download')
    expect(fetchMock.mock.calls[1][0]).toBe('http://localhost:3000/v1/images/batches/batch-1/items/item%2Fa/content?image_index=2')
  })

  it('preserves structured backend errors, status and request ID', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ error: { code: 'DOWNLOAD_LIMITED', message: 'Download is limited' } }, false, 429)))

    await expect(downloadBatchImageZip('sk-selected', 'batch-1')).rejects.toMatchObject({
      code: 'DOWNLOAD_LIMITED', message: 'Download is limited', status: 429, requestId: 'req-1',
    })
  })

  it('falls back to HTTP status text when an error body is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false, status: 503, statusText: 'Service Unavailable', headers: new Headers(),
      json: async () => { throw new SyntaxError('not json') },
    }))

    await expect(getBatchImageJob('sk-selected', 'batch-1')).rejects.toMatchObject({
      code: 503, status: 503, message: 'Service Unavailable', requestId: '',
    })
  })

  it('creates and revokes a download URL without retaining the anchor', () => {
    const create = vi.fn(() => 'blob:download')
    const revoke = vi.fn()
    vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const blob = new Blob(['zip'])

    saveBlob(blob, 'batch.zip')

    expect(create).toHaveBeenCalledWith(blob)
    expect(click).toHaveBeenCalledTimes(1)
    const anchor = click.mock.instances[0] as HTMLAnchorElement
    expect(anchor.download).toBe('batch.zip')
    expect(anchor.href).toBe('blob:download')
    expect(anchor.isConnected).toBe(false)
    expect(revoke).toHaveBeenCalledWith('blob:download')
  })
})
