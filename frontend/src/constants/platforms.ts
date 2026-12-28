import type { AccountPlatform, GroupPlatform } from '@/types'
import { BUILTIN_PLATFORM_CATALOG, listPlatforms, setPlatformCatalog, subscribePlatformCatalog, type PlatformCatalog } from './platformCatalog'

export type PlatformOption<T extends string = string> = { value: T; label: string }
let catalog: PlatformCatalog = BUILTIN_PLATFORM_CATALOG
const listeners = new Set<() => void>()

function rebuild(): PlatformOption<AccountPlatform>[] {
  return listPlatforms().map(spec => ({ value: spec.id, label: spec.display_name }))
}

export const CONCRETE_PLATFORM_OPTIONS: PlatformOption<AccountPlatform>[] = rebuild()
export const GROUP_PLATFORM_OPTIONS: PlatformOption<GroupPlatform>[] = [...CONCRETE_PLATFORM_OPTIONS, { value: 'composite', label: 'Composite' }]

function syncOptions(): void {
  CONCRETE_PLATFORM_OPTIONS.splice(0, CONCRETE_PLATFORM_OPTIONS.length, ...rebuild())
  GROUP_PLATFORM_OPTIONS.splice(0, GROUP_PLATFORM_OPTIONS.length, ...CONCRETE_PLATFORM_OPTIONS, { value: 'composite', label: 'Composite' })
  for (const listener of listeners) listener()
}
subscribePlatformCatalog(syncOptions)

export function replacePlatformCatalog(next: PlatformCatalog): void {
  catalog = next
  setPlatformCatalog(next)
}

export function subscribePlatforms(listener: () => void): () => void { listeners.add(listener); return () => listeners.delete(listener) }
export function currentPlatformCatalog(): PlatformCatalog { return catalog }
