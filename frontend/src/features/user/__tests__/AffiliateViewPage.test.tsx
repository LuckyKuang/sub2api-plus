import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import AffiliateViewPage from '../AffiliateViewPage'
import { renderUser, testUser } from './helpers'

const mocks = vi.hoisted(() => ({ detail: vi.fn(), transfer: vi.fn(), copy: vi.fn() }))
vi.mock('@/api/user', () => ({ userAPI: { getAffiliateDetail: mocks.detail, transferAffiliateQuota: mocks.transfer } }))
vi.mock('@/composables/useClipboard', () => ({ useClipboard: () => ({ copyToClipboard: mocks.copy }) }))

const detail = {
  aff_code: 'AFF123', effective_rebate_rate_percent: 12.5, aff_count: 0, aff_quota: 0,
  aff_history_quota: 0, aff_frozen_quota: 0, order_required: false, invitees: [],
}

function detailWithInvitees(count: number, overrides: Record<string, unknown> = {}) {
  return {
    ...detail, aff_count: count, aff_quota: 12.5, aff_history_quota: 30,
    invitees: Array.from({ length: count }, (_, index) => ({
      user_id: index + 1, email: `invitee-${index + 1}@example.test`, username: `User ${index + 1}`,
      total_rebate: index + 1, created_at: '2026-10-01T12:00:00Z',
    })),
    ...overrides,
  }
}

function pager() {
  return document.querySelector<HTMLElement>('.affiliate-pagination')!
}
const desktop = () => pager().querySelector<HTMLElement>('.pagination-desktop')!
const inviteeRows = () => Array.from(document.querySelectorAll('tbody tr')).map(row => row.querySelector('td')?.textContent)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.copy.mockResolvedValue(true)
  useAuthStore.setState({ user: testUser, refreshUser: vi.fn().mockResolvedValue(testUser) })
})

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

describe('AffiliateViewPage invited users, guidance and transfer', () => {
  it('groups invited and successful-invite counts in one stats card', async () => {
    const scenarios = [
      { order_required: true, successful_invitee_count: 7 },
      { order_required: true, successful_invitee_count: 0 },
      { order_required: false, successful_invitee_count: 7 },
    ]
    for (const scenario of scenarios) {
      mocks.detail.mockResolvedValue(detailWithInvitees(7, scenario))
      const view = await renderUser(<AffiliateViewPage />)
      expect(await screen.findByText('invitee-1@example.test')).toBeInTheDocument()
      const counts = document.querySelector<HTMLElement>('.affiliate-stats .affiliate-counts')!
      expect(counts).toHaveTextContent('Invited Users')
      expect(counts).toHaveTextContent('7')
      if (scenario.order_required) {
        expect(counts).toHaveTextContent('Successful Invites')
        expect(counts).toHaveTextContent(String(scenario.successful_invitee_count))
      } else {
        expect(counts).not.toHaveTextContent('Successful Invites')
      }
      expect(document.querySelectorAll('.affiliate-stats > .card')).toHaveLength(4)
      expect(mocks.transfer).not.toHaveBeenCalled()
      view.unmount()
    }
  })

  it('stacks long values and copy controls on mobile while retaining desktop rows', async () => {
    const affiliateCode = 'affiliate-code-that-is-long-enough-to-overflow-a-mobile-viewport'
    mocks.detail.mockResolvedValue({ ...detail, aff_code: affiliateCode })
    await renderUser(<AffiliateViewPage />)
    expect(await screen.findByText(affiliateCode)).toBeInTheDocument()
    const values = document.querySelectorAll('code')
    expect(values).toHaveLength(2)
    for (const value of values) {
      expect(value.classList.contains('min-w-0')).toBe(true)
      expect(value.classList.contains('break-all')).toBe(true)
      expect(value.classList.contains('sm:flex-1')).toBe(true)
      expect(value.classList.contains('sm:truncate')).toBe(true)
      const parent = value.parentElement!
      for (const cls of ['flex-col', 'items-stretch', 'sm:flex-row', 'sm:items-center']) expect(parent.classList.contains(cls)).toBe(true)
    }
    const copyButtons = Array.from(document.querySelectorAll('button')).filter(button => ['Copy Code', 'Copy Link'].includes(button.textContent || ''))
    expect(copyButtons).toHaveLength(2)
    for (const button of copyButtons) {
      expect(button.classList.contains('w-full')).toBe(true)
      expect(button.classList.contains('sm:w-auto')).toBe(true)
      expect(button.classList.contains('sm:shrink-0')).toBe(true)
    }
    fireEvent.click(copyButtons[0])
    fireEvent.click(copyButtons[1])
    expect(mocks.copy).toHaveBeenNthCalledWith(1, affiliateCode, 'Affiliate code copied')
    expect(mocks.copy).toHaveBeenNthCalledWith(2, `${window.location.origin}/register?aff=${encodeURIComponent(affiliateCode)}`, 'Invite link copied')
  })

  it('pages 32 real invited users in groups of ten with a two-row final page', async () => {
    mocks.detail.mockResolvedValue(detailWithInvitees(32))
    await renderUser(<AffiliateViewPage />)
    expect(await screen.findByText('invitee-1@example.test')).toBeInTheDocument()
    expect(inviteeRows()).toEqual(Array.from({ length: 10 }, (_, index) => `invitee-${index + 1}@example.test`))
    expect(within(desktop()).getByRole('button', { name: 'Previous page' })).toBeDisabled()
    fireEvent.click(within(desktop()).getByRole('button', { name: 'Next page' }))
    expect(inviteeRows()).toEqual(Array.from({ length: 10 }, (_, index) => `invitee-${index + 11}@example.test`))
    fireEvent.click(within(desktop()).getByRole('button', { name: 'Go to page 4' }))
    expect(inviteeRows()).toEqual(['invitee-31@example.test', 'invitee-32@example.test'])
    expect(within(desktop()).getByRole('button', { name: 'Next page' })).toBeDisabled()
    expect(desktop().querySelector('[aria-current="page"]')?.textContent).toBe('4')
    fireEvent.click(within(desktop()).getByRole('button', { name: 'Previous page' }))
    expect(inviteeRows()[0]).toBe('invitee-21@example.test')
    expect(inviteeRows()).toHaveLength(10)
    expect(mocks.detail).toHaveBeenCalledOnce()
    expect(mocks.transfer).not.toHaveBeenCalled()
    expect(mocks.copy).not.toHaveBeenCalled()
  })

  it.each([10, 11])('keeps the next-page boundary correct for %i invited users', async (count) => {
    mocks.detail.mockResolvedValue(detailWithInvitees(count))
    await renderUser(<AffiliateViewPage />)
    expect(await screen.findByText('invitee-1@example.test')).toBeInTheDocument()
    expect(inviteeRows()).toHaveLength(10)
    const next = within(desktop()).getByRole('button', { name: 'Next page' })
    if (count === 10) {
      expect(next).toBeDisabled()
    } else {
      expect(next).toBeEnabled()
      fireEvent.click(next)
      expect(inviteeRows()).toHaveLength(1)
      expect(inviteeRows()[0]).toContain('invitee-11@example.test')
      expect(within(desktop()).getByRole('button', { name: 'Next page' })).toBeDisabled()
    }
    expect(mocks.transfer).not.toHaveBeenCalled()
  })

  it('retains all four guidance steps and disables navigation for no invited users', async () => {
    mocks.detail.mockResolvedValue(detailWithInvitees(0))
    await renderUser(<AffiliateViewPage />)
    expect(await screen.findByText('No invited users yet')).toBeInTheDocument()
    expect(document.querySelectorAll('.affiliate-guide-card')).toHaveLength(4)
    expect(document.body.textContent).toContain('Newly earned rebates may have a waiting period before they can be transferred.')
    const empty = screen.getByTestId('affiliate-invitees-empty')
    expect(empty.classList.contains('flex')).toBe(true)
    expect(empty.classList.contains('items-center')).toBe(true)
    expect(empty.classList.contains('justify-center')).toBe(true)
    expect(empty).toHaveTextContent('No invited users yet')
    expect(desktop().querySelector('[aria-current="page"]')?.textContent).toBe('1')
    expect(within(desktop()).getByRole('button', { name: 'Previous page' })).toBeDisabled()
    expect(within(desktop()).getByRole('button', { name: 'Next page' })).toBeDisabled()
    expect(mocks.transfer).not.toHaveBeenCalled()
  })

  it('keeps transfer functional and clamps pagination when refreshed records shrink', async () => {
    const showSuccess = vi.spyOn(useAppStore.getState(), 'showSuccess')
    const refreshUser = vi.fn().mockResolvedValue(testUser)
    useAuthStore.setState({ user: testUser, refreshUser })
    mocks.transfer.mockResolvedValue({ transferred_quota: 12.5, balance: 30 })
    mocks.detail.mockResolvedValueOnce(detailWithInvitees(32)).mockResolvedValueOnce(detailWithInvitees(2, { aff_quota: 0 }))
    await renderUser(<AffiliateViewPage />)
    await screen.findByText('invitee-1@example.test')
    fireEvent.click(within(desktop()).getByRole('button', { name: 'Go to page 4' }))
    expect(inviteeRows()).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: /Transfer to Balance/ }))
    await waitFor(() => expect(mocks.transfer).toHaveBeenCalledOnce())
    await waitFor(() => expect(showSuccess).toHaveBeenCalled())
    expect(refreshUser).toHaveBeenCalledOnce()
    await waitFor(() => expect(inviteeRows()).toEqual(['invitee-1@example.test', 'invitee-2@example.test']))
    expect(desktop().querySelector('[aria-current="page"]')?.textContent).toBe('1')
    expect(screen.getByRole('button', { name: /Transfer to Balance/ })).toBeDisabled()
  })

  it('preserves the current page and permits retry after transfer fails', async () => {
    const showError = vi.spyOn(useAppStore.getState(), 'showError')
    const showSuccess = vi.spyOn(useAppStore.getState(), 'showSuccess')
    const refreshUser = vi.fn().mockResolvedValue(testUser)
    useAuthStore.setState({ user: testUser, refreshUser })
    mocks.transfer.mockRejectedValue(new Error('Transfer unavailable'))
    mocks.detail.mockResolvedValue(detailWithInvitees(32))
    await renderUser(<AffiliateViewPage />)
    await screen.findByText('invitee-1@example.test')
    fireEvent.click(within(desktop()).getByRole('button', { name: 'Go to page 4' }))
    fireEvent.click(screen.getByRole('button', { name: /Transfer to Balance/ }))
    await waitFor(() => expect(showError).toHaveBeenCalledOnce())
    expect(desktop().querySelector('[aria-current="page"]')?.textContent).toBe('4')
    expect(inviteeRows()).toHaveLength(2)
    expect(mocks.detail).toHaveBeenCalledOnce()
    expect(refreshUser).not.toHaveBeenCalled()
    expect(showSuccess).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /Transfer to Balance/ })).toBeEnabled()
  })
})
