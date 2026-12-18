import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import UsagePage from '../UsagePage'

const mocks = vi.hoisted(() => ({
  list: vi.fn(), getStats: vi.fn(), getModelStats: vi.fn(), getUserById: vi.fn(), listErrors: vi.fn(), breakdown: vi.fn(),
  searchUsers: vi.fn(), searchApiKeys: vi.fn(), groups: vi.fn(), accounts: vi.fn(), showError: vi.fn(), showSuccess: vi.fn(),
}))
vi.mock('@/api/admin/usage', () => ({
  default: { list: mocks.list, getStats: mocks.getStats },
  adminUsageAPI: { list: mocks.list, getStats: mocks.getStats },
}))
vi.mock('@/api/admin', () => ({ adminAPI: {
  usage: { searchUsers: mocks.searchUsers, searchApiKeys: mocks.searchApiKeys },
  dashboard: { getModelStats: mocks.getModelStats }, users: { getById: mocks.getUserById },
  ops: { listRequestErrors: mocks.listErrors }, groups: { list: mocks.groups }, accounts: { list: mocks.accounts },
} }))
vi.mock('@/api/admin/dashboard', () => ({ getUserBreakdown: mocks.breakdown }))
vi.mock('@/stores/app', () => {
  const state = { showError: mocks.showError, showSuccess: mocks.showSuccess, showInfo: vi.fn(), showToast: vi.fn() }
  const useAppStore = (selector?: (s: typeof state) => unknown) => selector ? selector(state) : state
  Object.assign(useAppStore, { getState: () => state })
  return { useAppStore }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key, i18n: { language: 'en' } }) }))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.list.mockResolvedValue({ items: [], total: 0 })
  mocks.getStats.mockResolvedValue({})
  mocks.getModelStats.mockResolvedValue({ models: [{ model: 'claude-3' }] })
  mocks.breakdown.mockResolvedValue({ items: [] })
  mocks.groups.mockResolvedValue({ items: [] })
  mocks.accounts.mockResolvedValue({ items: [] })
  mocks.searchUsers.mockResolvedValue([])
  mocks.searchApiKeys.mockResolvedValue([])
  mocks.getUserById.mockResolvedValue({ email: 'user@test.com' })
  mocks.listErrors.mockResolvedValue({ items: [], total: 0 })
})

describe('UserTokenRanking parity', () => {
  it('reloads when shared filters change', async () => {
    render(<MemoryRouter><UsagePage /></MemoryRouter>)
    await waitFor(() => expect(mocks.getModelStats).toHaveBeenCalled())
    await click(screen.getByRole('tab', { name: 'usage.tabs.ranking' }))
    await waitFor(() => expect(mocks.breakdown).toHaveBeenCalledTimes(1))
    await click(screen.getByRole('combobox', { name: 'usage.model' }))
    await click(await screen.findByRole('option', { name: 'claude-3' }))
    await waitFor(() => expect(mocks.breakdown).toHaveBeenCalledTimes(2))
    expect(mocks.breakdown).toHaveBeenLastCalledWith(expect.objectContaining({ model: 'claude-3' }))
  })
})
