import { describe, expect, it, vi } from 'vitest'
import { isStepUpBlocked, isStepUpCancelled, isStepUpRequired, StepUpCancelledError, stepUpBlockReason, useStepUp } from '@/lib/vueStepUp'

// Step-up must retry exactly once after explicit verification. Blocked and
// unrelated failures never prompt; cancellation has its own sentinel.
describe('step-up classification', () => {
  it('recognizes required and blocked markers from code or reason only', () => {
    expect(isStepUpRequired({ status: 403, code: 'STEP_UP_REQUIRED' })).toBe(true)
    expect(isStepUpRequired({ reason: 'STEP_UP_REQUIRED' })).toBe(true)
    expect(isStepUpRequired({ status: 500, code: 'INTERNAL' })).toBe(false)
    expect(isStepUpRequired(null)).toBe(false)
    expect(isStepUpBlocked({ code: 'STEP_UP_TOTP_NOT_ENABLED' })).toBe(true)
    expect(isStepUpBlocked({ reason: 'STEP_UP_ADMIN_API_KEY_FORBIDDEN' })).toBe(true)
    expect(isStepUpBlocked({ code: 'STEP_UP_REQUIRED' })).toBe(false)
    expect(stepUpBlockReason({ reason: 'STEP_UP_ADMIN_API_KEY_FORBIDDEN' })).toBe('STEP_UP_ADMIN_API_KEY_FORBIDDEN')
    expect(stepUpBlockReason({ code: 'OTHER' })).toBe('')
  })

  it('classifies cancellation separately from verification errors', () => {
    const cancelled = new StepUpCancelledError()
    expect(isStepUpCancelled(cancelled)).toBe(true)
    expect(isStepUpRequired(cancelled)).toBe(false)
    expect(isStepUpBlocked(cancelled)).toBe(false)
    expect(isStepUpCancelled({ code: 'STEP_UP_REQUIRED' })).toBe(false)
  })
})

describe('step-up prompt ownership', () => {
  it.each([true, false])('settles every concurrent waiter with %s and permits a fresh prompt', async verified => {
    const stepUp = useStepUp()
    const first = vi.fn()
    const second = vi.fn()
    const a = stepUp.prompt().then(first)
    const b = stepUp.prompt().then(second)
    expect(stepUp.visible.value).toBe(true)
    if (verified) stepUp.onVerified()
    else stepUp.onCancel()
    await Promise.all([a, b])
    expect(first).toHaveBeenCalledWith(verified)
    expect(second).toHaveBeenCalledWith(verified)
    expect(stepUp.visible.value).toBe(false)
    const next = stepUp.prompt()
    stepUp.onCancel()
    await expect(next).resolves.toBe(false)
  })

  it('returns a successful action directly without prompting', async () => {
    const stepUp = useStepUp()
    await expect(stepUp.run(async () => 42)).resolves.toBe(42)
    expect(stepUp.visible.value).toBe(false)
  })

  it.each([
    [{ status: 500, code: 'INTERNAL' }, false, ''],
    [{ status: 403, code: 'STEP_UP_TOTP_NOT_ENABLED' }, false, 'STEP_UP_TOTP_NOT_ENABLED'],
  ])('does not prompt for non-retryable failure %j', async (error, visible, reason) => {
    const stepUp = useStepUp()
    await expect(stepUp.run(async () => { throw error })).rejects.toBe(error)
    expect(stepUp.visible.value).toBe(visible)
    expect(stepUp.blockedReason.value).toBe(reason)
  })

  it('prompts on required verification and retries the action exactly once', async () => {
    const stepUp = useStepUp()
    const action = vi.fn().mockRejectedValueOnce({ code: 'STEP_UP_REQUIRED' }).mockResolvedValueOnce('saved')
    const pending = stepUp.run(action)
    await vi.waitFor(() => expect(stepUp.visible.value).toBe(true))
    expect(action).toHaveBeenCalledTimes(1)
    stepUp.onVerified()
    await expect(pending).resolves.toBe('saved')
    expect(action).toHaveBeenCalledTimes(2)
    expect(stepUp.visible.value).toBe(false)
  })

  it('throws cancellation instead of retrying or replaying the original error', async () => {
    const stepUp = useStepUp()
    const error = { code: 'STEP_UP_REQUIRED' }
    const action = vi.fn().mockRejectedValue(error)
    const pending = stepUp.run(action)
    await vi.waitFor(() => expect(stepUp.visible.value).toBe(true))
    stepUp.onCancel()
    await expect(pending).rejects.toBeInstanceOf(StepUpCancelledError)
    expect(action).toHaveBeenCalledTimes(1)
    expect(stepUp.visible.value).toBe(false)
  })
})
