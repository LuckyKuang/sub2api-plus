import { create } from 'zustand'
import type { Driver } from 'driver.js'

interface OnboardingState {
  tour: Driver | null
  replay: (() => void) | null
}

// Pages report successful creation only. A failed submit keeps its step open.
// A delayed completion from another step cannot advance the current guide.
export const useOnboardingStore = create<OnboardingState>(() => ({ tour: null, replay: null }))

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
