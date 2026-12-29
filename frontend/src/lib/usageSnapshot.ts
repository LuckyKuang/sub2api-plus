import { createUsageSnapshot } from '@/hooks/useUsageSnapshot'

/** Compatibility `useUsageSnapshot()` wrapper for migrated pages. */
export function useUsageSnapshot() {
  return createUsageSnapshot()
}
