import { useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UsageFilters, type UsageFiltersProps } from '../UsageFilters'

const mocks = vi.hoisted(() => ({
  searchUsers: vi.fn(), searchApiKeys: vi.fn(), groups: vi.fn(), accounts: vi.fn(), getUserById: vi.fn(), getModelStats: vi.fn(),
}))
vi.mock('@/api/admin', () => ({ adminAPI: {
  usage: { searchUsers: mocks.searchUsers, searchApiKeys: mocks.searchApiKeys },
  groups: { list: mocks.groups }, accounts: { list: mocks.accounts },
  users: { getById: mocks.getUserById }, dashboard: { getModelStats: mocks.getModelStats },
} }))
vi.mock('@/stores/auth', () => ({ useAuthStore: (selector: (state: { user: { id: number } }) => unknown) => selector({ user: { id: 99 } }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const defaultFilters = () => ({
  user_id: undefined, api_key_id: undefined, account_id: undefined, model: null, request_type: null,
  native_compaction_v2: null, billing_type: null, billing_mode: null, upstream_model_mismatch: null,
  group_id: null, start_date: '', end_date: '',
})
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const flush = async () => { await act(async () => { await Promise.resolve() }) }
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
function Harness({ initial, onChange, ...props }: Partial<UsageFiltersProps> & { initial?: Record<string, unknown>; onChange?: (next: Record<string, unknown>, immediate?: boolean) => void }) {
  const [filters, setFilters] = useState<Record<string, unknown>>(initial ?? defaultFilters())
  return <UsageFilters
    filters={filters}
    onChange={(next, immediate) => { setFilters(next); onChange?.(next, immediate) }}
    exporting={false}
    startDate="2026-05-01"
    endDate="2026-05-28"
    showActions={false}
    modelOptions={[]}
    workspace={false}
    {...props}
  />
}
const focusAndSearch = async (input: HTMLElement, value: string) => {
  await act(async () => { fireEvent.focus(input) })
  await change(input, value)
  await act(async () => { vi.advanceTimersByTime(300) })
  await flush()
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.groups.mockResolvedValue({ items: [] })
  mocks.accounts.mockResolvedValue({ items: [] })
  mocks.searchApiKeys.mockResolvedValue([])
  mocks.getUserById.mockImplementation(async (id: number) => ({ email: id === 7 ? 'workspace@test.com' : 'user@test.com' }))
})
afterEach(() => { vi.useRealTimers() })

describe('UsageFilters parity — user search dropdown', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mocks.searchUsers.mockReset()
  })

  it('portals workspace search results outside the scrolling fields and still applies the selected user', async () => {
    mocks.searchUsers.mockResolvedValue([{ id: 7, email: 'workspace@test.com', deleted: false }])
    const onChange = vi.fn()
    render(<Harness workspace showActions initial={defaultFilters()} onChange={onChange} />)
    const fields = document.querySelector<HTMLElement>('.usage-filter-fields')!
    const actions = document.querySelector<HTMLElement>('.usage-filter-actions')
    const advanced = document.querySelector<HTMLElement>('[data-testid="usage-advanced-filters"]')!
    expect(actions).not.toBeNull()
    expect(fields.contains(actions!)).toBe(false)
    expect(fields.contains(advanced)).toBe(false)
    expect(fields.children).toHaveLength(5)
    const input = screen.getByPlaceholderText('admin.usage.searchUserPlaceholder')
    await focusAndSearch(input, 'workspace')
    const menu = document.body.querySelector<HTMLElement>('[data-testid="usage-user-options"]')!
    expect(menu).not.toBeNull()
    expect(fields.contains(menu)).toBe(false)
    expect(menu.style.position).toBe('fixed')
    await click(menu.querySelector('button')!)
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ user_id: 7 }), true)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(input).toHaveValue('workspace@test.com')
    expect(document.body.querySelector('[data-testid="usage-user-options"]')).toBeNull()
  })

  it('pins the signed-in administrator first so an admin can switch back to their own view', async () => {
    mocks.searchUsers.mockResolvedValue([
      { id: 5, email: 'gone@test.com', deleted: true },
      { id: 3, email: 'other@test.com', deleted: false },
      { id: 99, email: 'admin@test.com', deleted: false },
    ])
    render(<Harness />)
    const input = screen.getByPlaceholderText('admin.usage.searchUserPlaceholder')
    await focusAndSearch(input, 'test')
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-testid="usage-user-options"] button'))
    expect(buttons[0]!.textContent).toContain('admin@test.com')
    expect(buttons[1]!.textContent).toContain('other@test.com')
    expect(buttons[2]!.textContent).toContain('gone@test.com')
  })

  it('labels deleted users, sorts active users before deleted ones, and selection sets user_id', async () => {
    mocks.searchUsers.mockResolvedValue([
      { id: 2, email: 'gone@test.com', deleted: true },
      { id: 1, email: 'active@test.com', deleted: false },
    ])
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)
    const input = screen.getByPlaceholderText('admin.usage.searchUserPlaceholder')
    await focusAndSearch(input, 'test')
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-testid="usage-user-options"] button'))
    const activeIdx = buttons.findIndex(button => button.textContent?.includes('active@test.com'))
    const deletedIdx = buttons.findIndex(button => button.textContent?.includes('gone@test.com'))
    expect(activeIdx).toBeGreaterThanOrEqual(0)
    expect(deletedIdx).toBeGreaterThan(activeIdx)
    expect(buttons[deletedIdx]!.textContent).toContain('admin.usage.userDeletedBadge')
    expect(buttons[activeIdx]!.textContent).not.toContain('admin.usage.userDeletedBadge')
    await click(buttons[activeIdx]!)
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ user_id: 1 }), true)
  })

  it('keeps results from the latest user search when responses arrive out of order', async () => {
    const first = deferred<Array<{ id: number; email: string; deleted: boolean }>>()
    const second = deferred<Array<{ id: number; email: string; deleted: boolean }>>()
    mocks.searchUsers.mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise)
    render(<Harness />)
    const input = screen.getByPlaceholderText('admin.usage.searchUserPlaceholder')
    await act(async () => { fireEvent.focus(input) })
    await change(input, 'a')
    await act(async () => { vi.advanceTimersByTime(300) })
    await change(input, 'ab')
    await act(async () => { vi.advanceTimersByTime(300) })
    await act(async () => { second.resolve([{ id: 2, email: 'ab@test.com', deleted: false }]) })
    await flush()
    expect(document.body.textContent).toContain('ab@test.com')
    await act(async () => { first.resolve([{ id: 1, email: 'a@test.com', deleted: false }]) })
    await flush()
    expect(document.body.textContent).toContain('ab@test.com')
    expect(document.body.textContent).not.toContain('a@test.com')
  })

  it('does not restore stale user results after the search is cleared', async () => {
    const pending = deferred<Array<{ id: number; email: string; deleted: boolean }>>()
    mocks.searchUsers.mockImplementationOnce(() => pending.promise)
    render(<Harness />)
    const input = screen.getByPlaceholderText('admin.usage.searchUserPlaceholder')
    await act(async () => { fireEvent.focus(input) })
    await change(input, 'stale')
    await act(async () => { vi.advanceTimersByTime(300) })
    await change(input, '')
    await act(async () => { vi.advanceTimersByTime(300) })
    await act(async () => { pending.resolve([{ id: 3, email: 'stale@test.com', deleted: false }]) })
    await flush()
    expect(document.body.textContent).not.toContain('stale@test.com')
  })
})

describe('UsageFilters parity — options and errors', () => {
  it('does not call dashboard.getModelStats on mount and renders model options from prop', async () => {
    render(<Harness modelOptions={['claude-3', 'gpt-4o']} />)
    expect(mocks.getModelStats).not.toHaveBeenCalled()
    await click(screen.getByRole('combobox', { name: 'usage.model' }))
    expect(Array.from(document.querySelectorAll('[role="option"]')).map(option => option.querySelector('.select-option-label')?.textContent)).toEqual([
      'admin.usage.allModels', 'claude-3', 'gpt-4o',
    ])
  })

  it('offers the refusal category and forwards the selected filter', async () => {
    const onChange = vi.fn()
    render(<Harness mode="errors" initial={{ ...defaultFilters(), error_category: undefined }} onChange={onChange} />)
    await click(document.querySelector('button.usage-filter-more')!)
    await click(screen.getByRole('combobox', { name: 'usage.errors.category' }))
    await click(await screen.findByRole('option', { name: 'usage.errors.categories.security_audit' }))
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ error_category: 'security_audit' }), true)
  })

  it('counts advanced filters by mode and hides the badge once expanded', async () => {
    const view = render(<UsageFilters filters={defaultFilters()} onChange={vi.fn()} exporting={false} startDate="2026-10-07" endDate="2026-10-08" modelOptions={[]} showActions={false} workspace={false} />)
    const badge = () => document.querySelector('[data-testid="usage-advanced-filter-count"]')
    expect(badge()).toBeNull()
    view.rerender(<UsageFilters filters={{ ...defaultFilters(), request_type: 'stream', billing_mode: 'token', group_id: 7 }} onChange={vi.fn()} exporting={false} startDate="2026-10-07" endDate="2026-10-08" modelOptions={[]} showActions={false} workspace={false} />)
    expect(badge()!.textContent).toBe('3')
    view.rerender(<UsageFilters filters={{ ...defaultFilters(), request_type: 'stream', error_category: 'security_audit' }} onChange={vi.fn()} exporting={false} startDate="2026-10-07" endDate="2026-10-08" modelOptions={[]} showActions={false} workspace={false} />)
    expect(badge()!.textContent).toBe('1')
    view.rerender(<UsageFilters filters={{ ...defaultFilters(), error_phase: 'upstream', status_code: 429, group_id: 3 }} mode="errors" onChange={vi.fn()} exporting={false} startDate="2026-10-07" endDate="2026-10-08" modelOptions={[]} showActions={false} workspace={false} />)
    expect(badge()!.textContent).toBe('3')
    view.rerender(<UsageFilters filters={{ ...defaultFilters(), request_type: 'stream', upstream_model_mismatch: true, completion_status: 'completed', usage_source: 'partial' }} mode="ranking" onChange={vi.fn()} exporting={false} startDate="2026-10-07" endDate="2026-10-08" modelOptions={[]} showActions={false} workspace={false} />)
    expect(badge()!.textContent).toBe('1')
    view.rerender(<UsageFilters filters={defaultFilters()} mode="errors" errorView="all" onChange={vi.fn()} exporting={false} startDate="2026-10-07" endDate="2026-10-08" modelOptions={[]} showActions={false} workspace={false} />)
    expect(badge()!.textContent).toBe('1')
    await click(document.querySelector('button.usage-filter-more')!)
    expect(badge()).toBeNull()
  })

  it('shows only cleanup-supported advanced filters and counts their active values', async () => {
    const view = render(<Harness mode="cleanup" initial={{ ...defaultFilters(), request_type: 'stream', native_compaction_v2: true, billing_mode: 'token', billing_type: 0, group_id: 7 }} />)
    const badge = document.querySelector('[data-testid="usage-advanced-filter-count"]')
    expect(badge).toHaveTextContent('3')
    await click(document.querySelector('button.usage-filter-more')!)
    expect(screen.getByRole('combobox', { name: 'usage.type' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'admin.usage.billingType' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'admin.usage.group' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'usage.compactionFilter' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'admin.usage.billingMode' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'admin.ops.errorDetails.view' })).not.toBeInTheDocument()
    view.unmount()
  })

  it('uses a wrapping bar for advanced rows in every mode while keeping primary fields inline', () => {
    for (const mode of ['usage', 'errors', 'ranking', 'cleanup'] as const) {
      const view = render(<UsageFilters filters={defaultFilters()} mode={mode} onChange={vi.fn()} exporting={false} startDate="2026-10-07" endDate="2026-10-08" modelOptions={[]} showActions={false} workspace={false} />)
      const advanced = document.querySelector('[data-testid="usage-advanced-filters"]')!
      expect(advanced.classList.contains('filter-bar')).toBe(true)
      expect(advanced.classList.contains('filter-bar--inline')).toBe(false)
      expect(advanced.querySelectorAll('.filter-field').length).toBeGreaterThan(0)
      expect(document.querySelector('.usage-filter-fields')!.classList.contains('filter-bar--inline')).toBe(true)
      view.unmount()
    }
  })

  it('omits pr-8 on search inputs until a value is selected', async () => {
    const view = render(<UsageFilters filters={defaultFilters()} onChange={vi.fn()} exporting={false} startDate="2026-10-07" endDate="2026-10-08" modelOptions={[]} showActions={false} workspace={false} />)
    const input = screen.getByPlaceholderText('admin.usage.searchUserPlaceholder')
    expect(input.classList.contains('pr-8')).toBe(false)
    view.rerender(<UsageFilters filters={{ ...defaultFilters(), user_id: 42 }} onChange={vi.fn()} exporting={false} startDate="2026-10-07" endDate="2026-10-08" modelOptions={[]} showActions={false} workspace={false} />)
    await flush()
    expect(input.classList.contains('pr-8')).toBe(true)
  })
})
