import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Driver } from 'driver.js'
import { useOnboardingStore } from '../onboarding'

describe('onboarding store', () => {
  beforeEach(() => {
    useOnboardingStore.setState({
      tour: null,
      replayCallback: null,
      nextStepCallback: null,
      isCurrentStepCallback: null,
      driverInstance: null,
    })
  })

  it('keeps callbacks inert until registered and propagates step failures', async () => {
    const replay = vi.fn()
    expect(useOnboardingStore.getState().replay()).toBeUndefined()
    await expect(useOnboardingStore.getState().nextStep()).resolves.toBeUndefined()
    expect(useOnboardingStore.getState().isCurrentStep('#keys')).toBe(false)
    expect(replay).not.toHaveBeenCalled()

    const nextStep = vi.fn().mockResolvedValue(undefined)
    const isCurrentStep = vi.fn().mockReturnValue(true)
    useOnboardingStore.getState().setReplayCallback(replay)
    useOnboardingStore.getState().setControlMethods({ nextStep, isCurrentStep })
    useOnboardingStore.getState().replay()
    await useOnboardingStore.getState().nextStep(500)
    expect(replay).toHaveBeenCalledTimes(1)
    expect(nextStep).toHaveBeenCalledWith(500)
    expect(useOnboardingStore.getState().isCurrentStep('#keys')).toBe(true)
    expect(isCurrentStep).toHaveBeenCalledWith('#keys')

    useOnboardingStore.getState().clearControlMethods()
    await useOnboardingStore.getState().nextStep(500)
    expect(nextStep).toHaveBeenCalledTimes(1)
    expect(useOnboardingStore.getState().isCurrentStep('#keys')).toBe(false)
    useOnboardingStore.getState().setReplayCallback(null)
    useOnboardingStore.getState().replay()
    expect(replay).toHaveBeenCalledTimes(1)
  })

  it('does not swallow control errors and reports only an active raw driver', async () => {
    const failure = new Error('tour failed')
    useOnboardingStore.getState().setControlMethods({
      nextStep: vi.fn().mockRejectedValue(failure),
      isCurrentStep: () => false,
    })
    await expect(useOnboardingStore.getState().nextStep()).rejects.toBe(failure)

    const driver = { isActive: vi.fn().mockReturnValue(true) } as unknown as Driver
    useOnboardingStore.getState().setDriverInstance(driver)
    expect(useOnboardingStore.getState().getDriverInstance()).toBe(driver)
    expect(useOnboardingStore.getState().isDriverActive()).toBe(true)
    driver.isActive = vi.fn().mockReturnValue(false)
    expect(useOnboardingStore.getState().isDriverActive()).toBe(false)
    useOnboardingStore.getState().setDriverInstance(null)
    expect(useOnboardingStore.getState().getDriverInstance()).toBeNull()
    expect(useOnboardingStore.getState().isDriverActive()).toBe(false)
  })
})
