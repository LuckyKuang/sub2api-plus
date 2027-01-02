import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClientProvider } from '@tanstack/react-query'
import { OpsConcurrencyCard } from '../OpsConcurrencyCard'
import { renderWithQuery } from '@/features/admin-advanced/testUtils'
import { deferred } from '@/features/user/__tests__/helpers'
import type { OpsConcurrencyStatsResponse, OpsUserConcurrencyStatsResponse } from '@/api/admin/ops'

const api = vi.hoisted(() => ({ concurrency: vi.fn(), availability: vi.fn(), users: vi.fn() }))
vi.mock('@/api/admin/ops', () => ({
  default: { getConcurrencyStats: api.concurrency, getAccountAvailabilityStats: api.availability, getUserConcurrencyStats: api.users },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: Record<string, unknown>) => values && Object.keys(values).length ? `${key}:${JSON.stringify(values)}` : key }) }))

const empty = { enabled: true, platform: {}, group: {}, account: {} }
const emptyAvailability = { enabled: true, platform: {}, group: {}, account: {} }

beforeEach(() => {
  vi.resetAllMocks()
  api.concurrency.mockResolvedValue(empty)
  api.availability.mockResolvedValue(emptyAvailability)
  api.users.mockResolvedValue({ enabled: true, user: {} })
})

describe('OpsConcurrencyCard platform view', () => {
  it('renders load thresholds, availability, queue, disabled and empty states without duplicate refreshes', async () => {
    const pending = deferred<OpsConcurrencyStatsResponse>()
    api.concurrency.mockReturnValueOnce(pending.promise)
    api.availability.mockResolvedValueOnce({
      enabled: true,
      platform: {
        alpha: { platform: 'alpha', total_accounts: 10, available_count: 5, rate_limit_count: 1, error_count: 2 },
        beta: { platform: 'beta', total_accounts: 10, available_count: 10, rate_limit_count: 0, error_count: 0 },
        gamma: { platform: 'gamma', total_accounts: 4, available_count: 4, rate_limit_count: 0, error_count: 0 },
        delta: { platform: 'delta', total_accounts: 4, available_count: 4, rate_limit_count: 0, error_count: 0 },
        overload: { platform: 'overload', total_accounts: 1, available_count: 1, rate_limit_count: 0, error_count: 0 },
        overflow: { platform: 'overflow', total_accounts: 1, available_count: 1, rate_limit_count: 0, error_count: 0 },
        availableOnly: { platform: 'availableOnly', total_accounts: 2, available_count: 1, rate_limit_count: 0, error_count: 0 },
      },
      group: {},
      account: {},
    })
    const view = renderWithQuery(<OpsConcurrencyCard platform="" />)
    expect(screen.getByTestId('ops-concurrency-card')).toHaveTextContent('common.loading')
    expect(screen.getByTitle('common.refresh')).toBeDisabled()
    expect(api.concurrency).toHaveBeenCalledWith(undefined, undefined, { signal: expect.any(AbortSignal) })
    expect(api.availability).toHaveBeenCalledWith(undefined, undefined, { signal: expect.any(AbortSignal) })

    await act(async () => pending.resolve({
      enabled: true,
      platform: {
        alpha: { current_in_use: 9, max_capacity: 10, waiting_in_queue: 2 },
        beta: { current_in_use: 7, max_capacity: 10, waiting_in_queue: 0 },
        gamma: { current_in_use: 5, max_capacity: 10, waiting_in_queue: 0 },
        delta: { current_in_use: 1, max_capacity: 10, waiting_in_queue: 0 },
        overload: { current_in_use: -10, max_capacity: 10, waiting_in_queue: 0 },
        overflow: { current_in_use: 15, max_capacity: 10, waiting_in_queue: 0 },
        idle: { current_in_use: 1, max_capacity: 0, waiting_in_queue: 0 },
      },
      group: {},
      account: {},
    }))
    await waitFor(() => expect(screen.getByText('ALPHA')).toBeInTheDocument())

    expect(screen.getByText('admin.ops.concurrency.byPlatform')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.concurrency.totalRows:{"count":8}')).toBeInTheDocument()
    expect(screen.getByText('90%')).toBeInTheDocument()
    expect(screen.getByText('70%')).toBeInTheDocument()
    expect(screen.getByText('50%')).toBeInTheDocument()
    expect(screen.getByText('10%')).toBeInTheDocument()
    expect(screen.getByText('150%')).toBeInTheDocument()
    expect(screen.getByText('-100%')).toBeInTheDocument()
    expect(screen.getAllByText('0/0').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('5/10').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('admin.ops.concurrency.queued:{"count":2}')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.concurrency.rateLimited:{"count":1}')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.concurrency.errorAccounts:{"count":2}')).toBeInTheDocument()
    expect(screen.getByText('AVAILABLEONLY')).toBeInTheDocument()
    expect(view.container.querySelector('[style*="width: 100%"]')).not.toBeNull()
    expect(view.container.querySelector('[style*="width: 0%"]')).not.toBeNull()
    expect(screen.getByTitle('common.refresh')).not.toBeDisabled()

    const next = deferred<OpsConcurrencyStatsResponse>()
    api.concurrency.mockReturnValueOnce(next.promise)
    fireEvent.click(screen.getByTitle('common.refresh'))
    await waitFor(() => expect(api.concurrency).toHaveBeenCalledTimes(2))
    expect(screen.getByTitle('common.refresh')).toBeDisabled()
    fireEvent.click(screen.getByTitle('common.refresh'))
    expect(api.concurrency).toHaveBeenCalledTimes(2)
    await act(async () => next.resolve(empty))

    api.concurrency.mockResolvedValueOnce({ ...empty, enabled: false })
    view.rerender(<QueryClientProvider client={view.client}><OpsConcurrencyCard platform="disabled-stats" /></QueryClientProvider>)
    await waitFor(() => expect(screen.getByText('admin.ops.concurrency.disabledHint')).toBeInTheDocument())

    api.concurrency.mockResolvedValueOnce(empty)
    api.availability.mockResolvedValueOnce({ ...emptyAvailability, enabled: false })
    view.rerender(<QueryClientProvider client={view.client}><OpsConcurrencyCard platform="disabled-availability" /></QueryClientProvider>)
    await waitFor(() => expect(screen.getByText('admin.ops.concurrency.disabledHint')).toBeInTheDocument())

    api.concurrency.mockResolvedValueOnce(empty)
    view.rerender(<QueryClientProvider client={view.client}><OpsConcurrencyCard platform="empty" /></QueryClientProvider>)
    await waitFor(() => expect(screen.getByText('admin.ops.concurrency.empty')).toBeInTheDocument())
  })

  it('reports load failures and recovers on refresh', async () => {
    api.concurrency.mockRejectedValueOnce(new Error('offline'))
    renderWithQuery(<OpsConcurrencyCard platform="" />)
    expect(await screen.findByRole('alert')).toHaveTextContent('admin.ops.concurrency.loadFailed')
    api.concurrency.mockResolvedValueOnce(empty)
    fireEvent.click(screen.getByTitle('common.refresh'))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })
})

describe('OpsConcurrencyCard grouped dimensions', () => {
  it('summarizes platform-filtered group rows with fallback names and status fields', async () => {
    api.concurrency.mockResolvedValueOnce({
      enabled: true, platform: {}, account: {},
      group: {
        1: { group_id: 1, group_name: 'OpenAI group', platform: 'openai', current_in_use: 1, max_capacity: 2, waiting_in_queue: 0 },
        2: { group_id: 2, group_name: '', platform: 'openai', current_in_use: 8, max_capacity: 10, waiting_in_queue: 1 },
        3: { group_id: 3, group_name: '', platform: 'anthropic', current_in_use: 2, max_capacity: 4, waiting_in_queue: 0 },
        4: { group_id: 4, group_name: 'Other', platform: 'anthropic', current_in_use: 4, max_capacity: 4, waiting_in_queue: 0 },
      } as never,
    })
    api.availability.mockResolvedValueOnce({
      enabled: true, platform: {}, account: {},
      group: {
        1: { group_id: 1, group_name: 'Availability fallback', platform: 'openai', total_accounts: 4, available_count: 4, rate_limit_count: 0, error_count: 0 },
        2: { group_id: 2, group_name: 'From availability', platform: 'openai', total_accounts: 4, available_count: 1, rate_limit_count: 1, error_count: 2 },
        3: { group_id: 3, group_name: '', platform: 'openai', total_accounts: 0, available_count: 0, rate_limit_count: 0, error_count: 0 },
        4: { group_id: 4, group_name: 'Hidden', platform: 'anthropic', total_accounts: 1, available_count: 1, rate_limit_count: 0, error_count: 0 },
        5: { group_id: 5, group_name: 'Only availability', platform: 'openai', total_accounts: 3, available_count: 2, rate_limit_count: 1, error_count: 1 },
      },
    })
    const { container } = renderWithQuery(<OpsConcurrencyCard platform="openai" />)
    await waitFor(() => expect(api.concurrency).toHaveBeenCalledWith('openai', undefined, expect.anything()))
    expect(screen.getByText('admin.ops.concurrency.byGroup')).toBeInTheDocument()
    expect(await screen.findByText('OpenAI group')).toBeInTheDocument()
    expect(screen.getByText('From availability')).toBeInTheDocument()
    expect(screen.getByText('#3')).toBeInTheDocument()
    expect(screen.getByText('Only availability')).toBeInTheDocument()
    expect(screen.queryByText('Other')).not.toBeInTheDocument()
    expect(screen.queryByText('Hidden')).not.toBeInTheDocument()
    const names = Array.from(container.querySelectorAll('.surface-subcard [title]')).map(node => node.getAttribute('title'))
    expect(names).toEqual(['From availability', 'OpenAI group', '#3', 'Only availability'])
  })

  it('summarizes account rows for a group, filters mismatches, sorts and renders status badges', async () => {
    api.concurrency.mockResolvedValueOnce({
      enabled: true, platform: {}, group: {},
      account: {
        10: { account_id: 10, account_name: '', platform: 'openai', group_id: 4, current_in_use: 4, max_capacity: 10, waiting_in_queue: 1 },
        11: { account_id: 11, account_name: 'Stats only', platform: 'openai', group_id: 4, current_in_use: 2, max_capacity: 10, waiting_in_queue: 0 },
        12: { account_id: 12, account_name: '', platform: 'anthropic', group_id: 5, current_in_use: 1, max_capacity: 10, waiting_in_queue: 0 },
        13: { account_id: 13, account_name: 'Mismatch', platform: 'openai', group_id: 9, current_in_use: 1, max_capacity: 10, waiting_in_queue: 0 },
        14: { account_id: 14, account_name: '', platform: 'openai', group_id: 9, current_in_use: 1, max_capacity: 10, waiting_in_queue: 0 },
        16: { account_id: 16, account_name: 'Only stats', platform: 'openai', group_id: 4, current_in_use: 0, max_capacity: 0, waiting_in_queue: 0 },
        17: { account_id: 17, account_name: '', platform: 'openai', group_id: 4, current_in_use: 0, max_capacity: 10, waiting_in_queue: 0 },
      },
    })
    api.availability.mockResolvedValueOnce({
      enabled: true, platform: {}, group: {},
      account: {
        10: { account_id: 10, account_name: 'Availability fallback', platform: 'anthropic', group_id: 4, has_error: true, is_rate_limited: true } as never,
        11: { account_id: 11, account_name: '', platform: 'anthropic', group_id: 4 },
        12: { account_id: 12, account_name: 'Cross group', platform: 'openai', group_id: 4, has_error: true },
        13: { account_id: 13, account_name: 'Mismatch avail', platform: 'openai', group_id: 9 },
        14: { account_id: 14, account_name: 'Status only', platform: 'openai', group_id: 4, is_rate_limited: true },
        15: { account_id: 15, account_name: 'Available only', platform: 'openai', group_id: 4 },
      },
    })
    const { container } = renderWithQuery(<OpsConcurrencyCard platform="" groupId={4} />)
    expect(await screen.findByText('Availability fallback')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.concurrency.byAccount')).toBeInTheDocument()
    expect(screen.getByText('#17')).toBeInTheDocument()
    expect(screen.getByText('Availability fallback')).toBeInTheDocument()
    expect(screen.getByText('Stats only')).toBeInTheDocument()
    expect(screen.getByText('Cross group')).toBeInTheDocument()
    expect(screen.getByText('Status only')).toBeInTheDocument()
    expect(screen.getByText('Available only')).toBeInTheDocument()
    expect(screen.getByText('Only stats')).toBeInTheDocument()
    expect(screen.queryByText('Mismatch')).not.toBeInTheDocument()
    expect(screen.queryByText('Mismatch avail')).not.toBeInTheDocument()
    const order = Array.from(container.querySelectorAll('.surface-subcard [title]')).map(node => node.getAttribute('title'))
    expect(order).toEqual(['Availability fallback', 'Cross group', 'Status only', 'Stats only', 'Only stats', '#17', 'Available only'])
    expect(screen.getAllByText('admin.ops.concurrency.errorAccounts:{"count":1}')).toHaveLength(2)
    expect(screen.getAllByText('admin.ops.concurrency.rateLimited:{"count":1}')).toHaveLength(2)
    expect(screen.getByText('admin.ops.concurrency.queued:{"count":1}')).toBeInTheDocument()
  })
})

describe('OpsConcurrencyCard user view', () => {
  it('switches to user view, sorts users, renders fallback names and returns to platform view', async () => {
    api.concurrency.mockResolvedValue(empty)
    api.availability.mockResolvedValue(emptyAvailability)
    api.users.mockResolvedValue({
      enabled: true,
      user: {
        1: { user_id: 1, username: 'alice', user_email: 'alice@example.test', current_in_use: 9, max_capacity: 10, load_percentage: 10, waiting_in_queue: 1 },
        2: { user_id: 2, username: '', user_email: 'bob@example.test', current_in_use: 5, max_capacity: 10, load_percentage: 20, waiting_in_queue: 0 },
        3: { user_id: 3, username: 'carol', user_email: 'carol@example.test', current_in_use: 5, max_capacity: 10, load_percentage: 80, waiting_in_queue: 2 },
      },
    } as OpsUserConcurrencyStatsResponse)
    const { container } = renderWithQuery(<OpsConcurrencyCard platform="" />)
    await waitFor(() => expect(api.concurrency).toHaveBeenCalled())
    const toggle = screen.getByTitle('admin.ops.concurrency.switchToUser')
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(toggle)
    await waitFor(() => expect(api.users).toHaveBeenCalledWith({ signal: expect.any(AbortSignal) }))
    expect(screen.getByText('admin.ops.concurrency.byUser')).toBeInTheDocument()
    expect(screen.getByTitle('admin.ops.concurrency.switchToPlatform')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('alice')).toBeInTheDocument()
    expect(screen.getByText('alice@example.test')).toBeInTheDocument()
    expect(screen.getByText('bob@example.test')).toBeInTheDocument()
    expect(screen.queryByText('admin.ops.concurrency.rateLimited:{"count":1}')).not.toBeInTheDocument()
    const order = Array.from(container.querySelectorAll('.surface-subcard [title]')).map(node => node.getAttribute('title'))
    expect(order).toEqual(['alice', 'carol', 'bob@example.test'])
    expect(screen.getByText('admin.ops.concurrency.queued:{"count":2}')).toBeInTheDocument()

    api.concurrency.mockResolvedValueOnce(empty)
    api.availability.mockResolvedValueOnce(emptyAvailability)
    fireEvent.click(screen.getByTitle('admin.ops.concurrency.switchToPlatform'))
    await waitFor(() => expect(api.concurrency).toHaveBeenCalledTimes(2))
    expect(screen.getByText('admin.ops.concurrency.byPlatform')).toBeInTheDocument()
  })

  it('disables the user view when user concurrency stats are unavailable', async () => {
    api.users.mockResolvedValueOnce({ enabled: false, user: {} })
    renderWithQuery(<OpsConcurrencyCard platform="" />)
    await waitFor(() => expect(api.concurrency).toHaveBeenCalled())
    fireEvent.click(screen.getByTitle('admin.ops.concurrency.switchToUser'))
    expect(await screen.findByText('admin.ops.concurrency.disabledHint')).toBeInTheDocument()
  })
})
