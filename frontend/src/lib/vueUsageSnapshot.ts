import { createUsageSnapshot } from '@/composables/useUsageSnapshot'

/** Vue-shaped `useUsageSnapshot()` for transpiled pages. */
export function useUsageSnapshot() {
  return createUsageSnapshot()
}
