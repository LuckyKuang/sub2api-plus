import { useSyncExternalStore } from 'react'

// Anti-flicker delay (ms): navigations faster than this never show the bar.
export const ANTI_FLICKER_DELAY = 100

let navigating = false
let visible = false
let navigationStartTime: number | null = null
let timer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}
function clearTimer(): void {
  if (timer !== null) clearTimeout(timer)
  timer = null
}

export function startNavigation(): void {
  navigationStartTime = Date.now()
  navigating = true
  clearTimer()
  timer = setTimeout(() => {
    if (navigating && !visible) {
      visible = true
      emit()
    }
  }, ANTI_FLICKER_DELAY)
}

export function endNavigation(): void {
  clearTimer()
  navigating = false
  navigationStartTime = null
  if (visible) {
    visible = false
    emit()
  }
}

export function getNavigationDuration(): number | null {
  return navigationStartTime === null ? null : Date.now() - navigationStartTime
}

/** Test helper: drop all state. */
export function resetNavigationLoading(): void {
  clearTimer()
  navigating = false
  visible = false
  navigationStartTime = null
  emit()
}

export function useNavigationLoading(): boolean {
  return useSyncExternalStore(listener => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }, () => visible, () => false)
}
