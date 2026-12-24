import { beforeEach, describe, expect, it, vi } from 'vitest'
import { adminComplianceShouldShow, useAdminComplianceStore } from '../adminCompliance'

// Acknowledgement requires the current phrase and language. Logout clears busy state.
// A resolved or failed stale fetch or acceptance cannot clear a newer request or a 423.
const api = vi.hoisted(() => ({ getStatus: vi.fn(), accept: vi.fn() }))
vi.mock('@/api/admin/compliance', () => ({ default: api }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
const store = useAdminComplianceStore.getState
const status = { required: true, version: 'current', ack_phrase_en: 'acknowledge' }
beforeEach(() => { store().reset(); vi.resetAllMocks() })
describe.each(['fetch', 'accept'])('compliance %s across logout', action => {
  const mock = action === 'fetch' ? api.getStatus : api.accept
  const run = () => action === 'fetch' ? store().fetchStatus() : store().accept('acknowledge')
  const busy = () => action === 'fetch' ? store().loading : store().submitting
  it('does not repopulate cleared state when an old request succeeds', async () => {
    mock.mockResolvedValueOnce(status)
    const pending = run()
    store().reset()
    expect(await pending).toEqual(status)
    expect(store().status).toBeNull()
    expect(store().initialized).toBe(false)
    expect(adminComplianceShouldShow(store())).toBe(false)
    expect(busy()).toBe(false)
  })
  it.each(['resolve', 'reject'])('keeps a new session pending when the old request %s', async outcome => {
    const stale = Promise.withResolvers<unknown>()
    const latest = Promise.withResolvers<unknown>()
    mock.mockReturnValueOnce(stale.promise).mockReturnValueOnce(latest.promise)
    const old = run().catch(error => error)
    store().reset()
    const pending = run()
    if (outcome === 'resolve') stale.resolve({ required: false })
    else stale.reject(new Error('offline'))
    await old
    expect(busy()).toBe(true)
    expect(store().status).toBeNull()
    latest.resolve(status)
    await pending
    expect(busy()).toBe(false)
    expect(store().status).toEqual(status)
    expect(adminComplianceShouldShow(store())).toBe(true)
  })
  it('keeps a newer mandatory prompt open when an old request succeeds', async () => {
    mock.mockResolvedValueOnce({ required: false })
    const pending = run()
    store().requireAcknowledgement(status)
    await pending
    expect(adminComplianceShouldShow(store())).toBe(true)
    expect(store().status?.version).toBe('current')
    expect(busy()).toBe(false)
  })
})
it('still updates compliance status during a normal fetch and acceptance', async () => {
  api.getStatus.mockResolvedValue(status)
  api.accept.mockResolvedValue({ ...status, required: false })
  await store().fetchStatus()
  expect(store().initialized).toBe(true)
  expect(adminComplianceShouldShow(store())).toBe(true)
  await store().accept('acknowledge')
  expect(api.accept).toHaveBeenCalledWith({ language: 'en', phrase: 'acknowledge' })
  expect(adminComplianceShouldShow(store())).toBe(false)
})
