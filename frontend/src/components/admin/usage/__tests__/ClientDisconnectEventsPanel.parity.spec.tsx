import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClientDisconnectRiskEvent } from '@/api/admin/usage'
import ClientDisconnectEventsPanel from '../ClientDisconnectEventsPanel'

const mocks = vi.hoisted(() => ({
  listClientDisconnectEvents: vi.fn(),
  searchUsers: vi.fn(),
  searchApiKeys: vi.fn(),
  showError: vi.fn(),
}))

vi.mock('@/api/admin/usage', () => {
  const api = {
    listClientDisconnectEvents: mocks.listClientDisconnectEvents,
    searchUsers: mocks.searchUsers,
    searchApiKeys: mocks.searchApiKeys,
  }
  return {
    default: api,
    adminUsageAPI: api,
    listClientDisconnectEvents: mocks.listClientDisconnectEvents,
    searchUsers: mocks.searchUsers,
    searchApiKeys: mocks.searchApiKeys,
  }
})

vi.mock('@/stores/app', () => {
  const state = { showError: mocks.showError }
  return { useAppStore: Object.assign(() => state, { getState: () => state }) }
})

vi.mock('@/utils/apiError', () => ({
  extractApiErrorMessage: (_error: unknown, fallback: string) => fallback,
}))

vi.mock('@/utils/format', () => ({
  formatDateTime: (value: string) => value,
}))

vi.mock('@/composables/usePersistedPageSize', () => ({
  getPersistedPageSize: () => 20,
}))

vi.mock('@/components/common/DateTimePicker', () => ({
  DateTimePicker: ({ value, onChange, 'aria-label': label }: { value?: string; onChange?: (value: string) => void; 'aria-label'?: string }) =>
    <input aria-label={label} value={value ?? ''} onChange={event => onChange?.(event.target.value)} />,
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

function eventResponse(requestId: string, enforce: boolean | undefined) {
  return {
    items: [{
      user_id: 7,
      user_email: 'owner@example.com',
      api_key_id: 11,
      api_key_name: 'Codex Desktop',
      request_id: requestId,
      session_id: 'codex-session-1',
      protocol: 'openai.responses',
      generation: 3,
      sequence: 9,
      outcome: 'client_disconnected' as const,
      completion_status: 'usage_missing' as const,
      usage_missing: true,
      consecutive_after: 10,
      threshold: 10,
      enforce,
      auto_banned: true,
      accepted_at: '2026-09-01T00:00:00Z',
      finalized_at: '2026-09-01T00:00:01Z',
    }] as ClientDisconnectRiskEvent[],
    total: 1,
    page: 1,
    page_size: 20,
    pages: 1,
  }
}

async function flush() {
  await act(async () => {
    for (let index = 0; index < 4; index += 1) await Promise.resolve()
  })
}

async function chooseSelect(testId: string, optionLabel: string) {
  const root = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
  expect(root).not.toBeNull()
  const trigger = within(root!).getByRole('combobox')
  await act(async () => { fireEvent.click(trigger) })
  const listbox = document.body.querySelector<HTMLElement>('[role="listbox"]')
  expect(listbox).not.toBeNull()
  const option = within(listbox!).getAllByRole('option').find(element => element.textContent?.trim() === optionLabel)
  expect(option).toBeTruthy()
  await act(async () => { fireEvent.click(option!) })
}

beforeEach(() => {
  mocks.listClientDisconnectEvents.mockReset()
  mocks.searchUsers.mockReset()
  mocks.searchApiKeys.mockReset()
  mocks.showError.mockReset()
  mocks.searchUsers.mockResolvedValue([{ id: 7, email: 'owner@example.com', deleted: false }])
  mocks.searchApiKeys.mockResolvedValue([{ id: 11, name: 'Codex Desktop', user_id: 7 }])
  mocks.listClientDisconnectEvents.mockResolvedValue(eventResponse('req-server-owned', true))
})

afterEach(() => { vi.useRealTimers() })

describe('ClientDisconnectEventsPanel', () => {
  it('shows metadata-only missing-usage and auto-ban lifecycle results', async () => {
    render(<ClientDisconnectEventsPanel />)
    await flush()

    expect(mocks.listClientDisconnectEvents).toHaveBeenCalledWith(expect.objectContaining({ page: 1, page_size: 20 }))
    const text = document.body.textContent || ''
    expect(text).toContain('owner@example.com')
    expect(text).toContain('Codex Desktop')
    expect(text).toContain('req-server-owned')
    expect(text).toContain('codex-session-1')
    expect(text).toContain('openai.responses')
    expect(text).toContain('admin.usage.disconnectEvents.usageMissing')
    expect(text).toContain('admin.usage.disconnectEvents.banned')
    const eventCells = Array.from(document.querySelectorAll('tbody tr td'))
    expect(eventCells[11]!.textContent).toBe('10')
    expect(eventCells[12]!.textContent).toBe('10')
    expect(mocks.showError).not.toHaveBeenCalled()
  })

  it('keeps workspace API-key suggestions outside the scrolling filter row and applies the chosen key', async () => {
    render(<ClientDisconnectEventsPanel workspace />)
    await flush()
    const input = screen.getByTestId('disconnect-api-key-filter')
    await act(async () => { fireEvent.focus(input) })
    await flush()
    const menu = document.body.querySelector<HTMLElement>('[data-testid="disconnect-api-key-options"]')!
    expect(menu).not.toBeNull()
    expect(screen.getByTestId('client-disconnect-events-panel').querySelector('.disconnect-filter-fields')!.contains(menu)).toBe(false)
    expect(menu.style.position).toBe('fixed')
    await act(async () => { fireEvent.click(menu.querySelector('button')!) })
    await flush()
    expect(mocks.listClientDisconnectEvents).toHaveBeenLastCalledWith(expect.objectContaining({ api_key_id: 11, page: 1 }))
    expect(document.body.querySelector('[data-testid="disconnect-api-key-options"]')).toBeNull()
  })

  it('forwards validated event filters from the UI', async () => {
    vi.useFakeTimers()
    const view = render(<ClientDisconnectEventsPanel />)
    await flush()
    mocks.listClientDisconnectEvents.mockClear()
    await act(async () => { fireEvent.click(screen.getByTestId('disconnect-advanced-toggle')) })

    const userFilter = screen.getByTestId('disconnect-user-filter')
    await act(async () => { fireEvent.focus(userFilter) })
    await act(async () => { fireEvent.change(userFilter, { target: { value: 'owner' } }) })
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    await flush()
    const userOption = Array.from(document.querySelectorAll('button')).find(button => button.textContent?.includes('owner@example.com'))!
    await act(async () => { fireEvent.click(userOption) })
    await flush()
    expect(mocks.listClientDisconnectEvents).toHaveBeenLastCalledWith(expect.objectContaining({ user_id: 7 }))

    const apiKeyFilter = screen.getByTestId('disconnect-api-key-filter')
    await act(async () => { fireEvent.focus(apiKeyFilter) })
    await flush()
    const apiKeyOption = Array.from(document.querySelectorAll('button')).find(button => button.textContent?.includes('Codex Desktop'))!
    await act(async () => { fireEvent.click(apiKeyOption) })
    await flush()
    await act(async () => { fireEvent.change(screen.getByTestId('disconnect-request-filter'), { target: { value: 'req-server-owned' } }) })
    await act(async () => { fireEvent.change(screen.getByTestId('disconnect-session-filter'), { target: { value: 'codex-session-1' } }) })
    await act(async () => { fireEvent.change(screen.getByTestId('disconnect-protocol-filter'), { target: { value: 'openai.responses' } }) })
    await act(async () => { fireEvent.change(screen.getByLabelText('admin.usage.disconnectEvents.acceptedFrom'), { target: { value: '2026-09-01T08:00' } }) })
    await act(async () => { fireEvent.change(screen.getByLabelText('admin.usage.disconnectEvents.acceptedTo'), { target: { value: '2026-09-02T08:00' } }) })
    await act(async () => { fireEvent.change(screen.getByLabelText('admin.usage.disconnectEvents.finalizedFrom'), { target: { value: '2026-09-01T08:01' } }) })
    await act(async () => { fireEvent.change(screen.getByLabelText('admin.usage.disconnectEvents.finalizedTo'), { target: { value: '2026-09-02T08:01' } }) })
    await chooseSelect('disconnect-outcome-filter', 'admin.usage.disconnectEvents.clientDisconnected')
    await chooseSelect('disconnect-completion-filter', 'admin.usage.disconnectEvents.usageMissing')
    await chooseSelect('disconnect-usage-source-filter', 'admin.usage.disconnectEvents.partial')
    await chooseSelect('disconnect-usage-missing-filter', 'common.yes')
    await chooseSelect('disconnect-enforce-filter', 'admin.usage.disconnectEvents.enforced')
    await chooseSelect('disconnect-auto-ban-filter', 'common.yes')
    await flush()

    expect(mocks.listClientDisconnectEvents).toHaveBeenLastCalledWith(expect.objectContaining({
      user_id: 7,
      api_key_id: 11,
      request_id: 'req-server-owned',
      session_id: 'codex-session-1',
      protocol: 'openai.responses',
      accepted_from: new Date('2026-09-01T08:00').toISOString(),
      accepted_to: new Date('2026-09-02T08:00').toISOString(),
      finalized_from: new Date('2026-09-01T08:01').toISOString(),
      finalized_to: new Date('2026-09-02T08:01').toISOString(),
      outcome: 'client_disconnected',
      completion_status: 'usage_missing',
      usage_source: 'partial',
      usage_missing: true,
      enforce: true,
      auto_banned: true,
      page: 1,
    }))

    mocks.listClientDisconnectEvents.mockClear()
    await act(async () => { fireEvent.change(userFilter, { target: { value: 'different-user' } }) })
    await flush()
    expect(mocks.listClientDisconnectEvents).toHaveBeenLastCalledWith(expect.objectContaining({
      user_id: undefined,
      api_key_id: undefined,
    }))
    view.unmount()
  })

  it('keeps the newest filter response and renders unknown enforcement accurately', async () => {
    let resolveInitial!: (value: ReturnType<typeof eventResponse>) => void
    const initialResponse = new Promise<ReturnType<typeof eventResponse>>(resolve => { resolveInitial = resolve })
    mocks.listClientDisconnectEvents.mockReset()
    mocks.listClientDisconnectEvents
      .mockReturnValueOnce(initialResponse)
      .mockResolvedValueOnce(eventResponse('newest-request', undefined))

    render(<ClientDisconnectEventsPanel />)
    await chooseSelect('disconnect-outcome-filter', 'admin.usage.disconnectEvents.clientDisconnected')
    await flush()

    let eventCells = Array.from(document.querySelectorAll('tbody tr td'))
    expect(eventCells[4]!.textContent).toBe('newest-request')
    expect(eventCells[13]!.textContent).toBe('-')

    await act(async () => { resolveInitial(eventResponse('stale-request', true)) })
    await flush()
    eventCells = Array.from(document.querySelectorAll('tbody tr td'))
    expect(eventCells[4]!.textContent).toBe('newest-request')
    expect(mocks.showError).not.toHaveBeenCalled()
  })

  it('lays out both advanced filter groups as wrapping rows while keeping primary fields inline', async () => {
    render(<ClientDisconnectEventsPanel />)
    await flush()
    await act(async () => { fireEvent.click(screen.getByTestId('disconnect-advanced-toggle')) })

    for (const testId of ['disconnect-advanced-attributes', 'disconnect-advanced-times']) {
      const row = screen.getByTestId(testId)
      expect(row.classList.contains('filter-bar')).toBe(true)
      expect(row.classList.contains('filter-bar--inline')).toBe(false)
      expect(row.querySelectorAll('.filter-field').length).toBeGreaterThan(0)
    }
    expect(document.querySelector('.disconnect-filter-fields')!.classList.contains('filter-bar--inline')).toBe(true)
  })

  it('collapses the 11 advanced filters by default, tracks active badge count, and resets all filters', async () => {
    render(<ClientDisconnectEventsPanel />)
    await flush()
    expect(screen.getByTestId('disconnect-advanced-panel')).not.toBeVisible()
    expect(screen.queryByTestId('disconnect-advanced-count')).not.toBeInTheDocument()

    await act(async () => { fireEvent.click(screen.getByTestId('disconnect-advanced-toggle')) })
    expect(screen.getByTestId('disconnect-advanced-panel')).toBeVisible()
    await act(async () => { fireEvent.change(screen.getByTestId('disconnect-request-filter'), { target: { value: 'req-123' } }) })
    await act(async () => { fireEvent.change(screen.getByTestId('disconnect-protocol-filter'), { target: { value: 'openai.responses' } }) })

    await act(async () => { fireEvent.click(screen.getByTestId('disconnect-advanced-toggle')) })
    expect(screen.getByTestId('disconnect-advanced-panel')).not.toBeVisible()
    expect(screen.getByTestId('disconnect-advanced-count')).toHaveTextContent('2')

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'common.reset' })) })
    await flush()
    expect(screen.queryByTestId('disconnect-advanced-count')).not.toBeInTheDocument()
    expect(mocks.listClientDisconnectEvents).toHaveBeenLastCalledWith(expect.objectContaining({
      request_id: undefined,
      protocol: undefined,
    }))
  })
})
