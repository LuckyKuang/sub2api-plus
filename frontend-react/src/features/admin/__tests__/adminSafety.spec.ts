import { beforeEach, describe, expect, it } from 'vitest'
import { adminSupportContext, setAdminSupportContext, supportRequestGeneration } from '@/utils/adminSupportContext'
import { ADMIN_PROVIDERS, assertCredentialOwner, assertSupportGeneration, credentialOwner, isSevenProviderPlatform, moveSortRow, subscriptionOperationKey } from '../safety'

describe('admin credential-owner safety', () => {
  const account = { id: 7, oauth_credential_owner: 'a'.repeat(64), proxy_id: 3 }

  it('accepts the exact owner revision captured when the editor opened', () => {
    expect(() => assertCredentialOwner(credentialOwner(account), account, 'oauth')).not.toThrow()
  })

  it.each([
    { name: 'rotated credentials', current: { ...account, oauth_credential_owner: 'b'.repeat(64) } },
    { name: 'changed proxy', current: { ...account, proxy_id: 9 } },
    { name: 'different account', current: { ...account, id: 8 } },
  ])('rejects $name without issuing a write', ({ current }) => {
    expect(() => assertCredentialOwner(credentialOwner(account), current, 'oauth')).toThrow(/changed|reopen/i)
  })

  it('rejects missing expected and missing OAuth owner revisions', () => {
    expect(() => assertCredentialOwner(null, account, 'oauth')).toThrow()
    expect(() => assertCredentialOwner(credentialOwner({ ...account, oauth_credential_owner: undefined }), { ...account, oauth_credential_owner: undefined }, 'oauth')).toThrow(/unavailable/i)
  })

  it('does not treat a non-OAuth account as requiring an OAuth owner', () => {
    expect(() => assertCredentialOwner(credentialOwner({ id: 1 }), { id: 1 }, 'apikey')).not.toThrow()
  })
})

describe('assistance generation safety', () => {
  beforeEach(() => setAdminSupportContext(null))

  it('accepts a response from the current generation', () => {
    setAdminSupportContext({ userId: 1, actorId: 99 })
    expect(() => assertSupportGeneration(supportRequestGeneration())).not.toThrow()
  })

  it('rejects a late response after the target changes and never falls back to self', () => {
    setAdminSupportContext({ userId: 1, actorId: 99 })
    const oldGeneration = supportRequestGeneration()
    setAdminSupportContext({ userId: 2, actorId: 99 })
    expect(adminSupportContext.value?.userId).toBe(2)
    expect(() => assertSupportGeneration(oldGeneration)).toThrow(/target changed/i)
  })
})

describe('optimistic group ordering', () => {
  const rows = [{ id: 1, sort_order: 0 }, { id: 2, sort_order: 1 }, { id: 3, sort_order: 2 }]

  it('moves a row and assigns contiguous server order values', () => {
    expect(moveSortRow(rows, 3, -1)).toEqual([{ id: 1, sort_order: 0 }, { id: 3, sort_order: 1 }, { id: 2, sort_order: 2 }])
  })

  it('does not mutate the snapshot used for rollback', () => {
    const before = structuredClone(rows)
    moveSortRow(rows, 1, 1)
    expect(rows).toEqual(before)
  })

  it.each([{ id: 1, direction: -1 as const }, { id: 3, direction: 1 as const }, { id: 99, direction: 1 as const }])('is a no-op at the boundary or for an unknown row: $id/$direction', ({ id, direction }) => {
    expect(moveSortRow(rows, id, direction)).toBe(rows)
  })
})

describe('subscription batch idempotency', () => {
  it('reuses one key after an ambiguous failure', () => {
    const keys = new Map<string, string>()
    const first = subscriptionOperationKey(keys, '1,2', 'extend:30', () => 'operation-a')
    const retry = subscriptionOperationKey(keys, '1,2', 'extend:30', () => 'operation-b')
    expect(retry).toBe(first)
    expect(keys.size).toBe(1)
  })

  it('creates a distinct key for changed scope or payload', () => {
    const keys = new Map<string, string>()
    subscriptionOperationKey(keys, '1,2', 'extend:30', () => 'operation-a')
    expect(subscriptionOperationKey(keys, '2,1', 'extend:30', () => 'operation-b')).toBe('operation-b')
    expect(subscriptionOperationKey(keys, '1,2', 'extend:60', () => 'operation-c')).toBe('operation-c')
  })

  it('allows a new operation after the definitive result clears its key', () => {
    const keys = new Map<string, string>()
    subscriptionOperationKey(keys, '1,2', 'reset_quota', () => 'operation-a')
    keys.delete('1,2:reset_quota')
    expect(subscriptionOperationKey(keys, '1,2', 'reset_quota', () => 'operation-b')).toBe('operation-b')
  })
})

describe('seven-provider page contract', () => {
  it.each(ADMIN_PROVIDERS)('recognizes %s without reducing it to an OAuth-only form', platform => {
    expect(isSevenProviderPlatform(platform)).toBe(true)
  })

  it('does not silently claim an unknown platform is one of the seven', () => {
    expect(isSevenProviderPlatform('future-provider')).toBe(false)
  })
})
