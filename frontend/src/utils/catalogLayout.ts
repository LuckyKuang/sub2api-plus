import type { CatalogLayout } from '@/types'

export function normalizeCatalogLayout(value: unknown): CatalogLayout {
  return value === 'list' || value === 'both' ? value : 'card'
}
