import { useSyncExternalStore } from 'react'
import type { Signal } from './signal'

export function useSignal<T>(signal: Signal<T>): T {
  return useSyncExternalStore(callback => signal.subscribe(callback), () => signal.value, () => signal.value)
}
