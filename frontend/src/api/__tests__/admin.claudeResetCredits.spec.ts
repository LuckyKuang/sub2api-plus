import { beforeEach, describe, expect, it, vi } from 'vitest'

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/api/client', () => ({ apiClient: { get, post } }))

import { getClaudeResetCredits, redeemClaudeResetCredit } from '../admin/claudeResetCredits'

const credits = {
  eligible: true,
  available_count: 1,
  credits: [{
    label: 'weekly', resets_left: 1, clears: ['five_hour'], percent_used: { five_hour: 100 },
    blocking: [], use_requires_limit: true, redeemable: true,
  }],
  fetched_at: '2026-12-17T12:00:00Z',
}

describe('Claude reset credits API', () => {
  beforeEach(() => {
    get.mockReset()
    post.mockReset()
  })

  // Success: read state and consume exactly the caller-selected confirmation key.
  // Failure: transport/forbidden errors propagate once; ambiguous failures do not rotate keys.
  // Boundary: ineligible/empty and non-reset outcomes are valid server answers.
  // Side effects: redemption sends no grant selection and never persists credentials or keys.
  it('loads reset credits for the requested account', async () => {
    get.mockResolvedValueOnce({ data: credits })
    await expect(getClaudeResetCredits(17)).resolves.toBe(credits)
    expect(get).toHaveBeenCalledWith('/admin/accounts/17/claude/reset-credits')
  })

  it('accepts an ineligible account with no credits', async () => {
    const data = { eligible: false, available_count: 0, credits: [], fetched_at: '2026-12-17T12:00:00Z' }
    get.mockResolvedValueOnce({ data })
    await expect(getClaudeResetCredits(18)).resolves.toBe(data)
  })

  it('redeems with the supplied idempotency key and no grant-selection body', async () => {
    const outcome = { outcome: 'reset', cleared: ['five_hour'], replayed: false, credits }
    post.mockResolvedValueOnce({ data: outcome })

    await expect(redeemClaudeResetCredit(17, 'operator-confirmation')).resolves.toBe(outcome)
    expect(post).toHaveBeenCalledTimes(1)
    expect(post).toHaveBeenCalledWith(
      '/admin/accounts/17/claude/reset-credits/redeem',
      undefined,
      { headers: { 'Idempotency-Key': 'operator-confirmation' } },
    )
  })

  it.each(['already_used', 'not_limited', 'cooldown', 'ineligible', 'unknown'] as const)(
    'returns the definite %s outcome unchanged instead of treating it as a transport failure',
    async kind => {
      const outcome = { outcome: kind, reason: 'server decision', replayed: false }
      post.mockResolvedValueOnce({ data: outcome })
      await expect(redeemClaudeResetCredit(17, 'same-confirmation')).resolves.toBe(outcome)
    },
  )

  it('preserves a replayed server result and reuses the same key after an ambiguous failure', async () => {
    const timeout = new Error('network timeout')
    const replayed = { outcome: 'reset', replayed: true }
    post.mockRejectedValueOnce(timeout).mockResolvedValueOnce({ data: replayed })

    await expect(redeemClaudeResetCredit(17, 'stable-key')).rejects.toBe(timeout)
    await expect(redeemClaudeResetCredit(17, 'stable-key')).resolves.toBe(replayed)
    expect(post).toHaveBeenCalledTimes(2)
    expect(post.mock.calls[1]).toEqual(post.mock.calls[0])
  })

  it('propagates forbidden redemption without retrying or changing local state', async () => {
    const forbidden = Object.assign(new Error('Forbidden'), { status: 403 })
    post.mockRejectedValueOnce(forbidden)
    const before = { local: localStorage.length, session: sessionStorage.length }

    await expect(redeemClaudeResetCredit(17, 'key')).rejects.toBe(forbidden)
    expect(post).toHaveBeenCalledTimes(1)
    expect({ local: localStorage.length, session: sessionStorage.length }).toEqual(before)
  })

  it('propagates read failures and never attempts redemption as a fallback', async () => {
    get.mockRejectedValueOnce(new Error('unavailable'))
    await expect(getClaudeResetCredits(17)).rejects.toThrow('unavailable')
    expect(post).not.toHaveBeenCalled()
  })
})
