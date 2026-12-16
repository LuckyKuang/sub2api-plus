import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AffiliateViewPage from '../AffiliateViewPage'
import { renderUser } from './helpers'

const mocks = vi.hoisted(() => ({ detail: vi.fn(), transfer: vi.fn() }))
vi.mock('@/api/user', () => ({ userAPI: { getAffiliateDetail: mocks.detail, transferAffiliateQuota: mocks.transfer } }))

const detail = {
  aff_code: 'AFF123', effective_rebate_rate_percent: 12.5, aff_count: 0, aff_quota: 0,
  aff_history_quota: 0, aff_frozen_quota: 0, order_required: false, invitees: [],
}

beforeEach(() => { vi.clearAllMocks() })

describe('AffiliateViewPage error recovery', () => {
  it('shows a retryable error and reloads the affiliate workspace', async () => {
    mocks.detail.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(detail)
    const user = userEvent.setup()
    await renderUser(<AffiliateViewPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load affiliate data')
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('AFF123')).toBeInTheDocument()
    await waitFor(() => expect(mocks.detail).toHaveBeenCalledTimes(2))
    expect(mocks.transfer).not.toHaveBeenCalled()
  })
})
