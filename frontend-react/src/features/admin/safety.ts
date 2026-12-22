import { supportRequestGeneration } from '@/utils/adminSupportContext'

export interface CredentialOwnerSnapshot {
  id: number
  oauth_credential_owner?: string
  proxy_id?: number | null
}

/** Capture a non-secret owner revision before opening a credential editor. */
export function credentialOwner(account: CredentialOwnerSnapshot): string {
  return `${account.id}:${account.oauth_credential_owner ?? ''}:${account.proxy_id ?? ''}`
}

/**
 * A credential write is valid only for the exact owner revision that was loaded.
 * A missing owner on an OAuth/setup-token account is not safe to overwrite.
 */
export function assertCredentialOwner(expected: string | null, current: CredentialOwnerSnapshot, type?: string): void {
  if (!expected || credentialOwner(current) !== expected) {
    throw new Error('Account credentials or owner changed. Reopen the account before retrying.')
  }
  if ((type === 'oauth' || type === 'setup-token') && !current.oauth_credential_owner) {
    throw new Error('The account credential owner is unavailable. Reopen the account before retrying.')
  }
}

/** Drop a response when the assistance target changed while it was in flight. */
export function assertSupportGeneration(generation: number): void {
  if (generation !== supportRequestGeneration()) throw new Error('Assistance target changed')
}

export interface SortableRow { id: number; sort_order?: number }

/** Stable server-order move used by optimistic group sorting. */
export function moveSortRow<T extends SortableRow>(rows: T[], id: number, direction: -1 | 1): T[] {
  const index = rows.findIndex(row => row.id === id)
  const target = index + direction
  if (index < 0 || target < 0 || target >= rows.length) return rows
  const next = rows.slice()
  ;[next[index], next[target]] = [next[target], next[index]]
  return next.map((row, position) => ({ ...row, sort_order: position }))
}

export const ADMIN_PROVIDERS = [
  'anthropic', 'openai', 'gemini', 'grok', 'antigravity', 'kimi', 'zhipu',
] as const

export function isSevenProviderPlatform(platform: string): boolean {
  return (ADMIN_PROVIDERS as readonly string[]).includes(platform)
}

/** Reuse a batch operation key after ambiguous failures; clear it only after a definitive response. */
export function subscriptionOperationKey(keys: Map<string, string>, scope: string, signature: string, generate: () => string): string {
  const key = `${scope}:${signature}`
  const existing = keys.get(key)
  if (existing) return existing
  const created = generate()
  keys.set(key, created)
  return created
}
