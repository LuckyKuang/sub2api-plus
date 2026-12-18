import { create } from 'zustand'
import type { Driver } from 'driver.js'

type VoidCallback = () => void
type NextStepCallback = (delay?: number) => Promise<void>
type IsCurrentStepCallback = (selector: string) => boolean

interface OnboardingState {
  tour: Driver | null
  replay: (() => void) | null
  replayCallback: VoidCallback | null
  nextStepCallback: NextStepCallback | null
  isCurrentStepCallback: IsCurrentStepCallback | null
  driverInstance: Driver | null
  setReplayCallback(callback: VoidCallback | null): void
  setControlMethods(methods: { nextStep: NextStepCallback; isCurrentStep: IsCurrentStepCallback }): void
  clearControlMethods(): void
  setDriverInstance(driver: Driver | null): void
  getDriverInstance(): Driver | null
  isDriverActive(): boolean
  nextStep(delay?: number): Promise<void>
  isCurrentStep(selector: string): boolean
}

// Pages report successful creation only. A failed submit keeps its step open.
// A delayed completion from another step cannot advance the current guide.
export const useOnboardingStore = create<OnboardingState>((set, get) => ({
  tour: null,
  replay: () => { get().replayCallback?.() },
  replayCallback: null,
  nextStepCallback: null,
  isCurrentStepCallback: null,
  driverInstance: null,
  setReplayCallback: replayCallback => set({ replayCallback }),
  setControlMethods: ({ nextStep, isCurrentStep }) => set({ nextStepCallback: nextStep, isCurrentStepCallback: isCurrentStep }),
  clearControlMethods: () => set({ nextStepCallback: null, isCurrentStepCallback: null }),
  setDriverInstance: driverInstance => set({ driverInstance }),
  getDriverInstance: () => get().driverInstance,
  isDriverActive: () => get().driverInstance?.isActive?.() ?? false,
  nextStep: async (delay = 0) => {
    const callback = get().nextStepCallback
    if (callback) await callback(delay)
  },
  isCurrentStep: selector => {
    const callback = get().isCurrentStepCallback
    return callback ? callback(selector) : false
  },
}))

export function advanceOnboarding(selector: string, delay = 500) {
  const { tour } = useOnboardingStore.getState()
  if (!tour?.isActive() || tour.getActiveStep()?.element !== selector) return
  const step = tour.getActiveIndex()
  window.setTimeout(() => {
    if (useOnboardingStore.getState().tour !== tour || !tour.isActive() || tour.getActiveIndex() !== step) return
    if (tour.isLastStep()) tour.destroy()
    else tour.moveNext()
  }, delay)
}
