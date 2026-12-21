import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePaymentStore } from '../payment'
import type { PaymentConfig } from '@/types/payment'

const { getConfig } = vi.hoisted(() => ({ getConfig: vi.fn() }))
vi.mock('@/api/payment', () => ({ paymentAPI: { getConfig } }))

const config = { stripe_publishable_key: 'pk_test_example', payment_enabled: true } as PaymentConfig

function deferred() {
  let resolve!: (value: { data: PaymentConfig }) => void
  let reject!: (error: Error) => void
  const promise = new Promise<{ data: PaymentConfig }>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

beforeEach(() => {
  usePaymentStore.setState({ config: null, configLoading: false, configLoaded: false })
  getConfig.mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => { vi.restoreAllMocks() })

describe('payment configuration requests', () => {
  it('waits for the same response for concurrent initial callers', async () => {
    const pending = deferred()
    getConfig.mockReturnValue(pending.promise)
    const store = usePaymentStore.getState()
    const first = store.fetchConfig()
    let finished = false
    const second = usePaymentStore.getState().fetchConfig().then(value => { finished = true; return value })
    await Promise.resolve()
    await Promise.resolve()
    expect(finished).toBe(false)
    expect(usePaymentStore.getState().configLoading).toBe(true)
    expect(getConfig).toHaveBeenCalledTimes(1)
    pending.resolve({ data: config })
    expect(await Promise.all([first, second])).toEqual([config, config])
    expect(usePaymentStore.getState().configLoading).toBe(false)
  })

  it('shares a forced refresh instead of returning stale cached configuration', async () => {
    getConfig.mockResolvedValueOnce({ data: config })
    await usePaymentStore.getState().fetchConfig()
    const pending = deferred()
    getConfig.mockReturnValueOnce(pending.promise)
    const first = usePaymentStore.getState().fetchConfig(true)
    const second = usePaymentStore.getState().fetchConfig(true)
    const updated = { ...config, stripe_publishable_key: 'pk_test_updated' }
    pending.resolve({ data: updated })
    expect(await Promise.all([first, second])).toEqual([updated, updated])
    expect(getConfig).toHaveBeenCalledTimes(2)
    expect(usePaymentStore.getState().config).toEqual(updated)
  })

  it('releases the shared request after failure so a later call can retry', async () => {
    const pending = deferred()
    getConfig.mockReturnValueOnce(pending.promise)
    const first = usePaymentStore.getState().fetchConfig()
    const second = usePaymentStore.getState().fetchConfig()
    pending.reject(new Error('offline'))
    expect(await Promise.all([first, second])).toEqual([null, null])
    expect(usePaymentStore.getState().configLoading).toBe(false)
    expect(usePaymentStore.getState().configLoaded).toBe(false)
    getConfig.mockResolvedValueOnce({ data: config })
    expect(await usePaymentStore.getState().fetchConfig()).toEqual(config)
    expect(getConfig).toHaveBeenCalledTimes(2)
  })

  it('returns cached configuration without another request', async () => {
    getConfig.mockResolvedValue({ data: config })
    await usePaymentStore.getState().fetchConfig()
    expect(await usePaymentStore.getState().fetchConfig()).toEqual(config)
    expect(getConfig).toHaveBeenCalledTimes(1)
  })
})
