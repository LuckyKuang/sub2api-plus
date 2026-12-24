import { describe, expect, it } from 'vitest'
import { account, change, modal, mocks, queryTestId, ready, submit, testId } from './EditAccountModal.testUtils'

const grok = (type = 'oauth', platform = 'grok') => account({ id: 12, platform, type, credentials: { access_token: 'token' }, extra: {} })

describe('EditAccountModal Grok media eligibility', () => {
  it.each([['grok', 'oauth', true], ['grok', 'apikey', false], ['openai', 'oauth', false]] as const)('shows the decision only for %s %s', async (platform, type, visible) => {
    modal(grok(type, platform))
    if (visible) {
      await ready('grok-media-eligibility-status')
      expect(mocks.eligibilityGet).toHaveBeenCalledWith(12)
      expect(testId('grok-media-eligibility-card')).toBeInTheDocument()
      expect(testId('grok-media-eligibility-mode')).toHaveValue('auto')
      expect(testId('grok-media-eligibility-status')).toHaveTextContent('billing_inconclusive')
    } else {
      expect(queryTestId('grok-media-eligibility-card')).toBeNull()
      expect(mocks.eligibilityGet).not.toHaveBeenCalled()
    }
  })

  it('uses the dedicated endpoint only when the mode changes', async () => {
    modal(grok())
    await ready('grok-media-eligibility-mode')
    await submit()
    expect(mocks.eligibilityUpdate).not.toHaveBeenCalled()
    change(testId('grok-media-eligibility-mode'), 'enabled')
    await submit()
    expect(mocks.eligibilityUpdate).toHaveBeenCalledExactlyOnceWith(12, 'enabled')
  })

  it('reports partial success and refreshes the saved decision after a dedicated save failure', async () => {
    mocks.eligibilityUpdate.mockRejectedValueOnce(new Error('eligibility failed'))
    modal(grok())
    await ready('grok-media-eligibility-mode')
    change(testId('grok-media-eligibility-mode'), 'disabled')
    await submit()
    expect(mocks.error).toHaveBeenCalledWith('admin.accounts.grokMediaEligibility.partialSave')
    expect(mocks.eligibilityGet).toHaveBeenCalledTimes(2)
    expect(mocks.success).not.toHaveBeenCalled()
    expect(testId('grok-media-eligibility-mode')).toHaveValue('auto')
  })

  it('keeps the account save and reports partial success when the eligibility refresh also fails', async () => {
    mocks.eligibilityUpdate.mockRejectedValueOnce(new Error('eligibility failed'))
    mocks.eligibilityGet.mockRejectedValueOnce(new Error('refresh failed'))
    modal(grok())
    await ready('grok-media-eligibility-mode')
    change(testId('grok-media-eligibility-mode'), 'enabled')
    await submit()
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.error).toHaveBeenCalledWith('admin.accounts.grokMediaEligibility.partialSave')
    expect(mocks.success).not.toHaveBeenCalled()
  })

  it('does not write eligibility for an unchanged auto decision', async () => {
    modal(grok())
    await ready('grok-media-eligibility-mode')
    await submit()
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.eligibilityUpdate).not.toHaveBeenCalled()
    expect(mocks.success).toHaveBeenCalledWith('admin.accounts.accountUpdated')
  })
})
