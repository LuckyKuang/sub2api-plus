import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UserTokenRanking } from '../UserTokenRanking'

const mocks = vi.hoisted(() => ({ getUserBreakdown: vi.fn() }))
vi.mock('@/api/admin/dashboard', () => ({ getUserBreakdown: mocks.getUserBreakdown }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) => options?.count !== undefined ? `${key}:${options.count}` : key,
  }),
}))

const item = (id: number, tokens: number, overrides: Record<string, unknown> = {}) => ({
  user_id: id,
  email: `u${id}@test.com`,
  requests: 10 + id,
  input_tokens: 1000 * id,
  output_tokens: 500 * id,
  cache_tokens: 250 * id,
  total_tokens: tokens,
  cost: 2,
  actual_cost: 0.1234,
  account_cost: 1,
  ...overrides,
})

function renderRanking(props: Record<string, unknown> = {}) {
  const onSelectUser = vi.fn()
  const view = render(<UserTokenRanking
    startDate="2026-07-01"
    endDate="2026-07-08"
    filters={{}}
    totalTokens={1000}
    onSelectUser={onSelectUser}
    {...props}
  />)
  return { ...view, onSelectUser }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getUserBreakdown.mockResolvedValue({ users: [item(1, 600), item(2, 400)] })
})

describe('UserTokenRanking parity', () => {
  it('loads with shared filters and default sort/limit, renders all columns, and selects a user row', async () => {
    const { onSelectUser } = renderRanking({ filters: { group_id: 3 }, model: 'claude-fable-5' })

    await waitFor(() => expect(mocks.getUserBreakdown).toHaveBeenCalledWith(expect.objectContaining({
      group_id: 3,
      model: 'claude-fable-5',
      start_date: '2026-07-01',
      end_date: '2026-07-08',
      sort_by: 'total_tokens',
      limit: 50,
    })))
    expect(await screen.findByText('admin.usage.tokenRanking.userCount:2')).toBeInTheDocument()

    const headers = screen.getAllByRole('columnheader').map(header => header.textContent?.trim())
    expect(headers).toEqual([
      '#',
      'admin.usage.tokenRanking.columns.user',
      'admin.usage.tokenRanking.columns.requests',
      'admin.usage.tokenRanking.columns.inputTokens',
      'admin.usage.tokenRanking.columns.outputTokens',
      'admin.usage.tokenRanking.columns.cacheTokens',
      'admin.usage.tokenRanking.columns.totalTokens↓',
      'admin.usage.tokenRanking.columns.cost',
    ])

    const rows = screen.getAllByRole('row')
    expect(rows).toHaveLength(3)
    const firstRow = rows[1]!
    expect(within(firstRow).getByText('1')).toHaveClass('bg-amber-100/[0.15]')
    expect(within(firstRow).getByTitle('u1@test.com')).toHaveTextContent('u1@test.com#1')
    expect(within(firstRow).getByText('11')).toBeInTheDocument()
    expect(within(firstRow).getByText('1.0K')).toBeInTheDocument()
    expect(within(firstRow).getByText('500')).toBeInTheDocument()
    expect(within(firstRow).getByText('250')).toBeInTheDocument()
    expect(within(firstRow).getByText('600')).toHaveTextContent('(60.0%)')
    expect(within(firstRow).getByText('$0.1234')).toBeInTheDocument()

    fireEvent.click(within(firstRow).getByTitle('u1@test.com'))
    expect(onSelectUser).toHaveBeenCalledWith(1, 'u1@test.com')
  })

  it('reloads when sorting changes and when the limit select changes', async () => {
    renderRanking()
    await waitFor(() => expect(mocks.getUserBreakdown).toHaveBeenCalledTimes(1))

    fireEvent.click(screen.getByText('admin.usage.tokenRanking.columns.requests'))
    await waitFor(() => expect(mocks.getUserBreakdown).toHaveBeenLastCalledWith(expect.objectContaining({
      sort_by: 'requests',
      limit: 50,
    })))

    const limitSelect = screen.getByTestId('ranking-limit-select')
    await act(async () => { fireEvent.click(within(limitSelect).getByRole('combobox')) })
    await act(async () => { fireEvent.click(await screen.findByRole('option', { name: 'Top 20' })) })

    await waitFor(() => expect(mocks.getUserBreakdown).toHaveBeenLastCalledWith(expect.objectContaining({
      sort_by: 'requests',
      limit: 20,
    })))
  })

  it('reloads when shared filters change', async () => {
    const { rerender } = renderRanking()
    await waitFor(() => expect(mocks.getUserBreakdown).toHaveBeenCalledTimes(1))

    rerender(<UserTokenRanking
      startDate="2026-07-01"
      endDate="2026-07-08"
      filters={{ user_id: 9 }}
      totalTokens={1000}
      onSelectUser={vi.fn()}
    />)
    await waitFor(() => expect(mocks.getUserBreakdown).toHaveBeenCalledTimes(2))
    expect(mocks.getUserBreakdown).toHaveBeenLastCalledWith(expect.objectContaining({ user_id: 9 }))
  })

  it('renders the empty state when no ranking rows match', async () => {
    mocks.getUserBreakdown.mockResolvedValue({ users: [] })
    renderRanking()

    expect(await screen.findByText('admin.dashboard.noDataAvailable')).toBeInTheDocument()
    expect(screen.getByText('admin.usage.tokenRanking.emptyDescription')).toBeInTheDocument()
    expect(screen.queryByText(/userCount/)).not.toBeInTheDocument()
  })
})
