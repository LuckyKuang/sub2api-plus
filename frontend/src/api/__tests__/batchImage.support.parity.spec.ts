import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/api/client', () => ({
  buildGatewayUrl: (path: string) => `https://gateway.test${path}`,
  buildApiUrl: (path: string) => `https://api.test${path}`,
}))

import {
  cancelBatchImageJob,
  deleteBatchImageJobRecord,
  getBatchImageJob,
  submitBatchImageJob,
} from '../batchImage'
import {
  rememberSupportImageKeys,
  setAdminSupportContext,
} from '@/utils/adminSupportContext'

const fetchMock = vi.fn()

function jsonResponse(value: unknown) {
  return new Response(JSON.stringify(value), { status: 200 })
}

describe('batch image assistance transport', () => {
  beforeEach(() => {
    setAdminSupportContext(null)
    localStorage.clear()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    setAdminSupportContext(null)
    vi.unstubAllGlobals()
  })

  // Success: personal GETs use the target administrator URL and key ID.
  // Failure: stale target responses abort; caller cancellation reaches fetch.
  // Boundary: unknown keys fail closed; writes are forbidden before transport.
  // Side effects: the user key never appears in the assisted URL or headers.
  it('uses administrator auth and the remembered key ID for assisted reads', async () => {
    setAdminSupportContext({ userId: 12, actorId: 3 })
    localStorage.setItem('auth_token', 'admin-token')
    rememberSupportImageKeys([{ id: 44, key: 'personal-secret' }])
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: 'batch-1' }))

    await getBatchImageJob('personal-secret', 'batch-1')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.test/admin/support/users/12/images/batches/batch-1?api_key_id=44')
    expect(init.headers).toEqual({
      Authorization: 'Bearer admin-token',
      'X-Admin-UI-Request': '1',
    })
    expect(JSON.stringify([url, init])).not.toContain('personal-secret')
    expect(init.credentials).toBe('include')
  })

  it.each([
    ['submit', () => submitBatchImageJob('personal-secret', { model: 'm', items: [] }, 'idem')],
    ['cancel', () => cancelBatchImageJob('personal-secret', 'batch-1')],
    ['delete', () => deleteBatchImageJobRecord('personal-secret', 'batch-1')],
  ] as const)('rejects assisted %s before any network side effect', async (_name, call) => {
    setAdminSupportContext({ userId: 12, actorId: 3 })
    rememberSupportImageKeys([{ id: 44, key: 'personal-secret' }])

    await expect(call()).rejects.toMatchObject({ code: 'ADMIN_SUPPORT_READ_ONLY', status: 403 })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects an assisted read for a key outside the current target before transport', async () => {
    setAdminSupportContext({ userId: 12, actorId: 3 })
    await expect(getBatchImageJob('other-key', 'batch-1')).rejects.toThrow('not in the current assistance view')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('aborts a response that arrives after the assistance target changes', async () => {
    setAdminSupportContext({ userId: 12, actorId: 3 })
    rememberSupportImageKeys([{ id: 44, key: 'personal-secret' }])
    let resolveFetch!: (value: Response) => void
    fetchMock.mockReturnValueOnce(new Promise<Response>(resolve => { resolveFetch = resolve }))

    const pending = getBatchImageJob('personal-secret', 'batch-1')
    setAdminSupportContext({ userId: 99, actorId: 3 })
    resolveFetch(jsonResponse({ id: 'stale-private-data' }))

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true)
  })

  it('aborts in-flight assisted fetch when the target changes', async () => {
    setAdminSupportContext({ userId: 12, actorId: 3 })
    rememberSupportImageKeys([{ id: 44, key: 'personal-secret' }])
    fetchMock.mockImplementationOnce((_url, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    }))

    const pending = getBatchImageJob('personal-secret', 'batch-1')
    setAdminSupportContext({ userId: 99, actorId: 3 })

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true)
  })

  it('keeps ordinary user reads on the gateway with the personal key', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: 'batch-1' }))
    await getBatchImageJob('personal-secret', 'batch-1')

    expect(fetchMock).toHaveBeenCalledWith('https://gateway.test/v1/images/batches/batch-1', {
      headers: { Authorization: 'Bearer personal-secret' },
    })
  })
})
