import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { Driver } from 'driver.js'
import { useOnboardingStore } from '../onboarding'

describe('onboarding store', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('keeps callbacks inert until registered and propagates step failures', async () => {
    const store = useOnboardingStore()
    const replay = vi.fn()
    expect(store.replay()).toBeUndefined()
    await expect(store.nextStep()).resolves.toBeUndefined()
    expect(store.isCurrentStep('#keys')).toBe(false)
    expect(replay).not.toHaveBeenCalled()

    const nextStep = vi.fn().mockResolvedValue(undefined)
    const isCurrentStep = vi.fn().mockReturnValue(true)
    store.setReplayCallback(replay)
    store.setControlMethods({ nextStep, isCurrentStep })
    store.replay()
    await store.nextStep(500)
    expect(replay).toHaveBeenCalledTimes(1)
    expect(nextStep).toHaveBeenCalledWith(500)
    expect(store.isCurrentStep('#keys')).toBe(true)
    expect(isCurrentStep).toHaveBeenCalledWith('#keys')

    store.clearControlMethods()
    await store.nextStep(500)
    expect(nextStep).toHaveBeenCalledTimes(1)
    expect(store.isCurrentStep('#keys')).toBe(false)
    store.setReplayCallback(null)
    store.replay()
    expect(replay).toHaveBeenCalledTimes(1)
  })

  it('does not swallow control errors and reports only an active raw driver', async () => {
    const store = useOnboardingStore()
    const failure = new Error('tour failed')
    store.setControlMethods({
      nextStep: vi.fn().mockRejectedValue(failure),
      isCurrentStep: () => false,
    })
    await expect(store.nextStep()).rejects.toBe(failure)

    const driver = { isActive: vi.fn().mockReturnValue(true) } as unknown as Driver
    store.setDriverInstance(driver)
    expect(store.getDriverInstance()).toBe(driver)
    expect(store.isDriverActive()).toBe(true)
    driver.isActive = vi.fn().mockReturnValue(false)
    expect(store.isDriverActive()).toBe(false)
    store.setDriverInstance(null)
    expect(store.getDriverInstance()).toBeNull()
    expect(store.isDriverActive()).toBe(false)
  })
})
