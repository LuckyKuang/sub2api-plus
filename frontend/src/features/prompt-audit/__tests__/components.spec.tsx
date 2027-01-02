import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import i18next from 'i18next'
import { loadLocaleMessages } from '@/i18n'
import RuntimeOverview from '../components/RuntimeOverview'
import EndpointPool from '../components/EndpointPool'
import PolicyPanel from '../components/PolicyPanel'
import FilterDeleteDialog from '../components/FilterDeleteDialog'
import { resolveDeleteRangeFilters, SCANNER_CATALOG } from '../viewModel'
import type { PromptAuditDraft, PromptAuditRuntime, PromptDeletePreview } from '../types'
import userEvent from '@testing-library/user-event'
import EventDetailDialog from '../components/EventDetailDialog'
import EventWorkspace from '../components/EventWorkspace'
import { emptyEventFilters } from '../viewModel'
import type { PromptAuditEvent } from '../types'
import { renderUser } from '@/features/user/__tests__/helpers'

function event(overrides: Partial<PromptAuditEvent> = {}): PromptAuditEvent {
  return {
    id: 11, job_id: 4,
    snapshot: {
      request_id: 'req-11', client_ip: '203.0.113.11', user_id: 7, username: 'Alice', user_email: 'alice@example.com',
      api_key_id: 2, api_key_name: 'Automation', group_id: 9, group_name: 'Standard', provider: 'openai',
      endpoint: '/v1/responses', protocol: 'openai', model: 'gpt-5', prompt_hash: 'hash-11',
      redacted_preview: 'redacted preview', full_prompt: 'complete retained prompt', full_prompt_truncated: false,
      prompt_length: 1200, message_count: 2, stage: 'http',
    },
    execution_mode: 'async_audit', decision: 'flag', risk_level: 'high', action: 'Warn',
    categories: ['pii'], matched_scanners: ['pii'], scanner_scores: { pii: 0.9 },
    scanner_evidence: { pii: 'PII' }, scanner_backend: 'local', scanner_version: '1.2',
    guard_endpoint_id: 'guard-1', policy_id: 'policy-1', policy_version: 3, config_version: 5,
    chunk_total: 2, matched_chunk_index: 1, input_limit: 4096, queue_delay_ms: 25, latency_ms: 1250,
    issue_summaries: [], created_at: '2026-07-16T10:00:00Z', ...overrides,
  }
}

beforeEach(() => {
  localStorage.clear()
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } })
})
afterEach(async () => { await act(async () => { await i18next.changeLanguage('en') }) })

describe('Prompt Audit event details (port parity)', () => {
  it('shows truncated retention, risk evidence and boundary durations without pretending content is complete', async () => {
    const u = userEvent.setup()
    const detail = event({ snapshot: { ...event().snapshot, full_prompt_truncated: true }, scanner_evidence: { pii: 'PII' } })
    await renderUser(<EventDetailDialog show event={detail} loading={false} />)
    expect(screen.getByRole('alert')).toHaveTextContent('truncated at the storage limit')
    expect(document.querySelector('[data-test="summary-prompt-full"]')).toHaveTextContent('complete retained prompt')
    await u.click(screen.getByRole('tab', { name: 'Specific risks' }))
    const riskPanel = document.querySelector('#prompt-audit-event-panel-risks') as HTMLElement
    expect(riskPanel).toBeVisible()
    expect(riskPanel.querySelector('[data-test="risk-guard-return"] pre')).toHaveTextContent('"pii": "PII"')
    expect(riskPanel.querySelector('[data-test="risk-guard-return"] pre')).toHaveTextContent('"queue_delay_ms": 25')
    expect(riskPanel).toHaveTextContent('No derived risk summaries for this event.')
    await u.click(screen.getByRole('tab', { name: 'Technical details' }))
    const technical = document.querySelector('#prompt-audit-event-panel-technical') as HTMLElement
    expect(technical).toHaveTextContent('Truncated')
    expect(technical).toHaveTextContent('1.25 s')
    expect(technical).toHaveTextContent('25 ms')
  })

  it('falls back to redacted text, preserves unknown labels and resets to summary when the event changes', async () => {
    const u = userEvent.setup()
    const first = event({ decision: 'unknown_decision' as never, action: 'Custom', execution_mode: 'future_mode' as never })
    first.snapshot.full_prompt = ''
    first.snapshot.redacted_preview = 'redacted only'
    function ChangingEvent() {
      const [current, setCurrent] = useState(first)
      return <>
        <button onClick={() => setCurrent(event({ id: 12 }))}>next event</button>
        <EventDetailDialog show event={current} loading={false} />
      </>
    }
    await renderUser(<ChangingEvent />)
    expect(document.querySelector('[data-test="summary-prompt-full"]')).toHaveTextContent('redacted only')
    expect(screen.getByText('unknown_decision · Custom')).toBeInTheDocument()
    expect(screen.getAllByText('future_mode')).toHaveLength(2)
    await u.click(screen.getByRole('tab', { name: 'Technical details' }))
    expect(screen.getByRole('tab', { name: 'Technical details' })).toHaveAttribute('aria-selected', 'true')
    await u.click(screen.getByRole('button', { name: 'next event' }))
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Audit summary' })).toHaveAttribute('aria-selected', 'true'))
    expect(document.querySelector('[data-test="summary-prompt-full"]')).toHaveTextContent('complete retained prompt')
  })

  it('shows the full unredacted prompt and structured guard return on the risks tab', async () => {
    const u = userEvent.setup()
    const detail = event({ snapshot: { ...event().snapshot, redacted_preview: 'redacted prompt body', full_prompt: 'complete unmasked prompt body' }, scanner_evidence: { pii: 'PII evidence' } })
    await renderUser(<EventDetailDialog show event={detail} loading={false} />)
    await u.click(screen.getByRole('tab', { name: 'Specific risks' }))
    expect(document.querySelector('[data-test="risk-prompt-preview"]')).toHaveTextContent('complete unmasked prompt body')
    expect(document.querySelector('[data-test="risk-prompt-preview"]')).not.toHaveTextContent('redacted prompt body')
    expect(document.querySelector('[data-test="risk-prompt-full"]')).toHaveClass('overflow-auto')
    expect(document.querySelector('[data-test="risk-guard-return"]')).toHaveTextContent('"pii": "PII evidence"')
    expect(document.querySelector('[data-test="download-prompt"]')).not.toBeInTheDocument()
  })

  it('falls back to the redacted preview for legacy truncated events without a download', async () => {
    const u = userEvent.setup()
    const detail = event({ snapshot: { ...event().snapshot, full_prompt: '', redacted_preview: 'legacy redacted preview', full_prompt_truncated: true } })
    await renderUser(<EventDetailDialog show event={detail} loading={false} />)
    await u.click(screen.getByRole('tab', { name: 'Specific risks' }))
    expect(document.querySelector('[data-test="risk-prompt-full"]')).toHaveTextContent('legacy redacted preview')
    expect(document.querySelector('[data-test="prompt-truncated-warning"]')).toHaveTextContent('truncated')
    expect(document.querySelector('[data-test="download-prompt"]')).not.toBeInTheDocument()
  })

  it('wraps keyboard tab navigation and does not expose event content while loading', async () => {
    const u = userEvent.setup()
    const view = await renderUser(<EventDetailDialog show event={event()} loading={false} />)
    const summary = screen.getByRole('tab', { name: 'Audit summary' })
    summary.focus()
    await u.keyboard('{ArrowLeft}')
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Technical details' })).toHaveFocus())
    await u.keyboard('{ArrowRight}')
    await waitFor(() => expect(summary).toHaveFocus())
    view.rerender(<EventDetailDialog show event={event()} loading />)
    expect(screen.getByText('Loading...')).toHaveAttribute('aria-busy', 'true')
    expect(document.querySelector('[data-test="summary-prompt-full"]')).not.toBeInTheDocument()
  })
})

describe('Prompt Audit event workspace (port parity)', () => {
  function props(overrides: Record<string, unknown> = {}) {
    return {
      events: [event(), event({ id: 12 })], total: 42, page: 2, pageSize: 20,
      filters: emptyEventFilters(), selectedIds: [] as number[], loading: false, error: '',
      onFiltersChange: vi.fn(), onSearch: vi.fn(), onSelection: vi.fn(), onPage: vi.fn(),
      onPageSize: vi.fn(), onView: vi.fn(), onDelete: vi.fn(), onBatchDelete: vi.fn(), onPreviewDelete: vi.fn(),
      ...overrides,
    }
  }

  it('emits detached search/reset filters and hides destructive batch actions without a selection', async () => {
    const u = userEvent.setup()
    const callbacks = props()
    await renderUser(<EventWorkspace {...callbacks} />)
    expect(screen.queryByRole('button', { name: /Delete selected/ })).toBeNull()
    expect(document.querySelector('[data-test="prompt-events-bulk-actions"]')).toBeNull()
    await u.type(screen.getByRole('textbox', { name: 'Keyword' }), 'invoice')
    expect(callbacks.onFiltersChange).toHaveBeenLastCalledWith(expect.objectContaining({ keyword: 'invoice' }))
    expect(callbacks.onSearch).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: 'Search' }))
    expect(callbacks.onSearch).toHaveBeenCalledTimes(1)
    const submitted = callbacks.onSearch.mock.calls[0][0]
    expect(submitted).not.toBe(callbacks.filters)
    await u.click(screen.getByRole('button', { name: 'Reset' }))
    expect(callbacks.onSearch).toHaveBeenLastCalledWith(emptyEventFilters())
  })

  it('shows the bulk selection bar above the table with clear and delete actions', async () => {
    const u = userEvent.setup()
    const callbacks = props({ selectedIds: [11, 12] })
    await renderUser(<EventWorkspace {...callbacks} />)
    const bar = document.querySelector<HTMLElement>('[data-test="prompt-events-bulk-actions"]')!
    expect(bar).toHaveTextContent('2 events selected')
    expect(bar).toHaveClass('event-bulk-bar')
    await u.click(within(bar).getByRole('button', { name: 'Delete selected (2)' }))
    expect(callbacks.onBatchDelete).toHaveBeenCalledTimes(1)
    await u.click(within(bar).getByRole('button', { name: 'Clear selection' }))
    expect(callbacks.onSelection).toHaveBeenLastCalledWith([])
  })

  it('selects only visible event IDs, filters by IP and emits row/pager actions without deleting', async () => {
    const u = userEvent.setup()
    const callbacks = props()
    await renderUser(<EventWorkspace {...callbacks} />)
    await u.click(screen.getByRole('checkbox', { name: 'Select event 11' }))
    expect(callbacks.onSelection).toHaveBeenLastCalledWith([11])
    await u.click(screen.getByRole('checkbox', { name: 'Select all events on this page' }))
    expect(callbacks.onSelection).toHaveBeenLastCalledWith([11, 12])
    const row = document.querySelector('[data-test="event-11"]') as HTMLElement
    await u.click(within(row).getByRole('button', { name: 'Filter by IP 203.0.113.11' }))
    expect(callbacks.onSearch).toHaveBeenLastCalledWith(expect.objectContaining({ client_ip: '203.0.113.11' }))
    await u.click(within(row).getByRole('button', { name: 'View' }))
    await u.click(within(row).getByRole('button', { name: 'Delete' }))
    expect(callbacks.onView).toHaveBeenCalledWith(11)
    expect(callbacks.onDelete).toHaveBeenCalledWith(11)
    expect(callbacks.onBatchDelete).not.toHaveBeenCalled()
    await u.click(screen.getAllByRole('button', { name: 'Go to page 3' })[0])
    expect(callbacks.onPage).toHaveBeenCalledWith(3)
  })

  it('keeps identity fields separate, supports selection, and opens filter deletion from the toolbar', async () => {
    const u = userEvent.setup()
    const callbacks = props()
    await renderUser(<EventWorkspace {...callbacks} />)
    const row = document.querySelector('[data-test="event-11"]') as HTMLElement
    expect(within(row).getByText('Alice')).toBeInTheDocument()
    expect(within(row).getByText('alice@example.com')).toBeInTheDocument()
    expect(within(row).getByText('Automation')).toBeInTheDocument()
    const apiKeyLabel = within(row).getByText('API Key name')
    const apiKeyLine = apiKeyLabel.parentElement!
    const apiKeyValue = within(row).getByText('Automation')
    expect(apiKeyLine).toHaveClass('max-w-60')
    expect(apiKeyLabel).toHaveClass('min-w-20', 'flex-none', 'whitespace-nowrap')
    expect(apiKeyValue).toHaveClass('min-w-0', 'flex-1', 'truncate')
    fireEvent.click(document.querySelector('[data-test="filter-delete"]') as HTMLElement)
    expect(callbacks.onPreviewDelete).toHaveBeenCalledOnce()
    await u.click(screen.getByRole('checkbox', { name: 'Select event 11' }))
    expect(callbacks.onSelection).toHaveBeenLastCalledWith([11])
    await u.click(within(row).getByRole('button', { name: 'Filter by IP 203.0.113.11' }))
    expect(callbacks.onSearch).toHaveBeenLastCalledWith(expect.objectContaining({ client_ip: '203.0.113.11' }))
    expect(document.querySelector('[data-test="event-table-scroll"] table')).not.toBeNull()
    expect(document.querySelector('[data-test="event-table-scroll"] form')).toBeNull()
    expect(document.querySelector('[data-test="event-table-scroll"] [data-test="pagination"]')).toBeNull()
  })

  it('submits every filter from the fixed toolbar, resets them, and preserves pagination controls', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 6, 15, 12, 0, 0))
    const u = userEvent.setup()
    const callbacks = props({ events: [] })
    await renderUser(<EventWorkspace {...callbacks} />)
    const form = document.querySelector('form') as HTMLFormElement
    const search = document.querySelector('[data-test="event-search"]') as HTMLButtonElement
    expect(search).toHaveAttribute('form')
    expect(form.querySelectorAll('label')).toHaveLength(12)
    const primary = screen.getByTestId('event-primary-filters')
    const advanced = screen.getByTestId('event-advanced-panel')
    expect(primary.querySelectorAll('label')).toHaveLength(4)
    expect(advanced.querySelectorAll('label')).toHaveLength(8)
    expect(primary.lastElementChild?.className).toContain('event-actions')

    const selectTriggers = primary.querySelectorAll<HTMLElement>('[role="combobox"]')
    await u.click(selectTriggers[0]!)
    await u.click(await screen.findByRole('option', { name: 'Flag' }))
    await u.click(primary.querySelectorAll<HTMLElement>('[role="combobox"]')[1]!)
    await u.click(await screen.findByRole('option', { name: 'High' }))
    await u.type(screen.getByRole('textbox', { name: 'Client IP' }), '203.0.113.9')
    await u.type(screen.getByRole('textbox', { name: 'Keyword' }), 'retained phrase')
    await u.click(screen.getByTestId('event-advanced-toggle'))
    await u.type(screen.getByRole('textbox', { name: 'Endpoint' }), '/v1/responses')
    await u.type(screen.getByRole('spinbutton', { name: 'Group ID' }), '3')
    await u.type(screen.getByRole('spinbutton', { name: 'User ID' }), '7')
    await u.type(screen.getByRole('spinbutton', { name: 'API Key ID' }), '11')
    await u.type(screen.getByRole('textbox', { name: 'Request ID' }), 'request-42')
    await u.type(screen.getByRole('textbox', { name: 'Prompt SHA-256' }), 'b'.repeat(64))

    await u.click(screen.getByRole('button', { name: 'Start time' }))
    await u.click(await screen.findByRole('gridcell', { name: /July 1, 2026/ }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Hours' }), { target: { value: '08' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Minutes' }), { target: { value: '30' } })
    await u.click(screen.getByRole('button', { name: 'Apply' }))

    await u.click(screen.getByRole('button', { name: 'End time' }))
    await u.click(await screen.findByRole('gridcell', { name: /July 2, 2026/ }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Hours' }), { target: { value: '18' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Minutes' }), { target: { value: '45' } })
    await u.click(screen.getByRole('button', { name: 'Apply' }))

    const filters = {
      decision: 'flag', risk_level: 'high', endpoint: '/v1/responses', client_ip: '203.0.113.9',
      group_id: '3', user_id: '7', api_key_id: '11', request_id: 'request-42',
      prompt_hash: 'b'.repeat(64), keyword: 'retained phrase', start_at: '2026-07-01T08:30', end_at: '2026-07-02T18:45',
    }
    await u.click(search)
    expect(callbacks.onSearch).toHaveBeenLastCalledWith(filters)
    fireEvent.submit(form)
    expect(callbacks.onSearch).toHaveBeenLastCalledWith(filters)
    await u.click(document.querySelector('[data-test="event-reset"]') as HTMLElement)
    expect(callbacks.onSearch).toHaveBeenLastCalledWith(emptyEventFilters())
    expect(screen.getByRole('textbox', { name: 'Keyword' })).toHaveValue('')
    expect(screen.queryByTestId('event-advanced-count')).not.toBeInTheDocument()

    await u.click(screen.getAllByRole('button', { name: 'Go to page 3' })[0]!)
    expect(callbacks.onPage).toHaveBeenCalledWith(3)
    await u.click(screen.getByRole('combobox', { name: 'Per page' }))
    await u.click(screen.getByRole('option', { name: '50' }))
    expect(callbacks.onPageSize).toHaveBeenCalledWith(50)
  })

  it('shows failure and empty/loading states without exposing stale rows as current results', async () => {
    const callbacks = props({ loading: true })
    const view = await renderUser(<EventWorkspace {...callbacks} error="Events unavailable" />)
    expect(screen.getByRole('alert')).toHaveTextContent('Events unavailable')
    expect(screen.getByText('Loading...')).toHaveAttribute('aria-busy', 'true')
    expect(document.querySelector('[data-test="event-11"]')).not.toBeInTheDocument()
    view.rerender(<EventWorkspace {...props({ events: [] })} />)
    expect(screen.getByText('No matching events.')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Select all events on this page' })).not.toBeChecked()
  })

  it('collapses eight advanced filters, counts only active values, and resets every filter', async () => {
    const u = userEvent.setup()
    const callbacks = props({ events: [] })
    await renderUser(<EventWorkspace {...callbacks} />)
    const primary = screen.getByTestId('event-primary-filters')
    const advanced = screen.getByTestId('event-advanced-panel')
    expect(primary.querySelectorAll('.filter-field')).toHaveLength(4)
    expect(advanced.querySelectorAll('.filter-field')).toHaveLength(8)
    expect(advanced).not.toBeVisible()
    expect(screen.queryByTestId('event-advanced-count')).not.toBeInTheDocument()
    await u.click(screen.getByTestId('event-advanced-toggle'))
    expect(advanced).toBeVisible()
    await u.type(screen.getByRole('textbox', { name: 'Endpoint' }), '/v1/responses')
    await u.type(screen.getByRole('textbox', { name: 'Request ID' }), 'req-99')
    await u.click(screen.getByTestId('event-advanced-toggle'))
    expect(advanced).not.toBeVisible()
    expect(screen.getByTestId('event-advanced-count')).toHaveTextContent('2')
    await u.click(screen.getByRole('button', { name: 'Reset' }))
    expect(screen.queryByTestId('event-advanced-count')).not.toBeInTheDocument()
    expect(callbacks.onSearch).toHaveBeenLastCalledWith(emptyEventFilters())
    expect(callbacks.filters).toEqual(emptyEventFilters())
  })
})

describe('Prompt Audit runtime, endpoint and policy components', () => {
  function runtime(database: string, redis: string): PromptAuditRuntime {
    return {
      process_status: 'running', effective_mode: 'blocking', expected_config_version: 7, active_config_version: 7,
      worker_total: 4, worker_active: 1, queue_capacity: 100,
      queue: { staging: 0, queued: 0, processing: 1, retry: 0, done: 5, failed: 0, active: 1 },
      processed_total: 5, failed_total: 0, enqueued_total: 5, dropped_total: 0,
      extraction_attempted: 7, extraction_succeeded: 5, extraction_empty: 1, extraction_failed: 1,
      last_processed_at: '2026-07-16T00:05:00Z', last_error_at: '2026-07-16T00:01:00Z',
      last_error_code: 'prompt_guard_unavailable', last_error_message: 'Prompt Guard unavailable',
      database_status: database, redis_status: redis, endpoints: {},
      guard_metrics: { total: 1, allowed: 1, flagged: 0, blocked: 0, unavailable: 0, invalid: 0, timeouts: 0, failovers: 0, bulkhead_full: 0, record_failed: 0 },
    }
  }

  it.each([
    { locale: 'en', database: 'ok', redis: 'error', label: 'Database: Healthy · Redis: Error', extraction: 'Content extraction coverage' },
    { locale: 'zh', database: 'error', redis: 'ok', label: '数据库：异常 · Redis：正常', extraction: '内容提取覆盖' },
  ])('surfaces extraction outcomes and translates dependency states in $locale', async ({ locale, database, redis, label, extraction }) => {
    await renderUser(<RuntimeOverview runtime={runtime(database, redis)} loading={false} error="" />)
    await loadLocaleMessages('zh')
    await act(async () => { await i18next.changeLanguage(locale) })
    expect(document.querySelector('[data-test="extraction-metrics"]')).toHaveTextContent(extraction)
    expect(document.querySelector('[data-test="extraction-metric-attempted"] dd')).toHaveTextContent('7')
    expect(document.querySelector('[data-test="extraction-metric-succeeded"] dd')).toHaveTextContent('5')
    expect(document.querySelector('[data-test="extraction-metric-empty"] dd')).toHaveTextContent('1')
    expect(document.querySelector('[data-test="extraction-metric-failed"] dd')).toHaveClass('text-red-700')
    expect(screen.getByText('prompt_guard_unavailable')).toBeInTheDocument()
    expect(screen.getByText(label)).toBeInTheDocument()
    expect(screen.queryByText('admin.promptAudit.runtime.dependencySummary')).not.toBeInTheDocument()
    await i18next.changeLanguage('en')
  })

  function endpoint(token_status = 'configured') {
    return { id: 'guard-1', name: 'Guard One', protocol: 'openai_compatible' as const, base_url: 'http://127.0.0.1:8000', model: 'guard-model', timeout_ms: 3000, input_limit: 4000, enabled: true, has_token: true, token_status: token_status as never, token: '', clear_token: false }
  }

  it('keeps a blank secret, replaces it without clearing, and emits a probe action', async () => {
    const u = userEvent.setup()
    const onUpdateEndpoints = vi.fn()
    const onProbe = vi.fn()
    await renderUser(<EndpointPool endpoints={[endpoint()]} probeResults={{}} probingIds={[]} onUpdateEndpoints={onUpdateEndpoints} onProbe={onProbe} />)
    expect(screen.getByText('API Key configured')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Edit' }))
    const token = screen.getByLabelText('API Key')
    expect(token).toHaveValue('')
    expect(token).toHaveAttribute('placeholder', expect.stringContaining('Leave blank'))
    expect(screen.getByLabelText('Unicode characters per chunk')).toHaveAttribute('max', '100000')
    await u.click(screen.getByLabelText('Explicitly clear the saved API Key'))
    await u.type(token, 'replacement-canary')
    await u.click(document.querySelector<HTMLButtonElement>('[data-test="save-endpoint"]')!)
    expect(onUpdateEndpoints).toHaveBeenCalledWith([expect.objectContaining({ token: 'replacement-canary', clear_token: false })])
    await u.click(screen.getByRole('button', { name: 'Test connection' }))
    expect(onProbe).toHaveBeenCalledWith(expect.objectContaining({ id: 'guard-1' }))
  })

  it('requires re-entry for an undecryptable saved credential', async () => {
    const u = userEvent.setup()
    await renderUser(<EndpointPool endpoints={[endpoint('invalid')]} probeResults={{}} probingIds={[]} />)
    expect(screen.getByText('API Key cannot be decrypted; re-enter it')).toBeInTheDocument()
    expect(screen.queryByText('API Key configured')).not.toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.getByLabelText('API Key')).toHaveAttribute('placeholder', expect.stringContaining('encryption key changed'))
  })

  it('searches groups without hiding stale selections and exposes nine scanners and bounded workers', async () => {
    const u = userEvent.setup()
    const draft: PromptAuditDraft = { enabled: true, blocking_enabled: false, store_pass_events: false, effective_mode: 'async_audit', strategy: 'priority', worker_count: 4, queue_capacity: 100, scanners: SCANNER_CATALOG.map(item => item.id), all_groups: false, group_ids: [1, 99], endpoints: [endpoint()], config_version: 1, updated_at: '', updated_by: 0, change_summary: '' }
    const onUpdateDraft = vi.fn()
    await renderUser(<PolicyPanel draft={draft} groups={[{ id: 1, name: 'Alpha', platform: 'openai', status: 'active' }, { id: 2, name: 'Beta', platform: 'claude', status: 'inactive' }]} onUpdateDraft={onUpdateDraft} />)
    expect(screen.getByText(/99/)).toBeInTheDocument()
    expect(screen.getAllByRole('checkbox', { name: /PII|Personal|Identity/i }).length).toBeGreaterThan(0)
    expect(document.querySelectorAll('input[type="checkbox"][aria-label^="admin.promptAudit.scanners."]')).toHaveLength(0)
    expect(document.querySelectorAll('input[type="checkbox"]')).toHaveLength(11)
    await u.type(screen.getByRole('searchbox', { name: 'Search groups' }), 'Beta')
    expect(screen.getByText('Beta')).toBeInTheDocument()
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument()
    fireEvent.input(screen.getByRole('spinbutton', { name: 'Worker count' }), { target: { value: '6' } })
    expect(onUpdateDraft).toHaveBeenLastCalledWith(expect.objectContaining({ worker_count: 6 }))
    expect(screen.getByRole('spinbutton', { name: 'Worker count' })).toHaveAttribute('max', '32')
  })
})

describe('Prompt Audit filter deletion boundaries', () => {
  const byTest = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`)!
  it('resolves preset cutoffs independently and preserves explicit custom ranges', () => {
    const now = Date.parse('2026-07-17T12:00:00Z')
    expect(resolveDeleteRangeFilters(emptyEventFilters(), '7d', now)).toMatchObject({ start_at: '1970-01-01T00:00:00.000Z', end_at: '2026-07-10T12:00:00.000Z' })
    expect(resolveDeleteRangeFilters(emptyEventFilters(), 'all', now)).toMatchObject({ start_at: '1970-01-01T00:00:00.000Z', end_at: '2026-07-17T12:00:00.000Z' })
    const custom = { ...emptyEventFilters(), start_at: '2026-07-01T00:00', end_at: '2026-07-02T00:00' }
    expect(resolveDeleteRangeFilters(custom, 'custom', now)).toEqual(custom)
  })

  it('validates custom ranges, previews exact criteria and confirms only after a nonempty preview', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-07-15T12:00:00'))
    const u = userEvent.setup()
    const onPreview = vi.fn()
    const onConfirm = vi.fn()
    let setPreviewValue!: (value: PromptDeletePreview | null) => void
    function Harness() {
      const [preview, setPreview] = useState<PromptDeletePreview | null>(null)
      setPreviewValue = setPreview
      return <FilterDeleteDialog show initialFilters={emptyEventFilters()} preview={preview} previewing={false} deleting={false} onPreview={onPreview} onConfirm={onConfirm} />
    }
    await renderUser(<Harness />)
    expect(byTest('range-preset-7d')).toBeChecked()
    expect(byTest('confirm-filter-delete')).toBeEnabled()
    await u.click(byTest('range-preset-custom'))
    expect(byTest('confirm-filter-delete')).toBeDisabled()
    expect(byTest('run-delete-preview')).toBeDisabled()
    expect(onConfirm).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: 'Start time' }))
    await u.click(screen.getByRole('gridcell', { name: 'July 1, 2026' }))
    await u.click(screen.getByRole('button', { name: 'Apply' }))
    await u.click(screen.getByRole('button', { name: 'End time' }))
    await u.click(screen.getByRole('gridcell', { name: 'July 2, 2026' }))
    await u.click(screen.getByRole('button', { name: 'Apply' }))
    vi.useRealTimers()
    await u.click(byTest('run-delete-preview'))
    expect(onPreview).toHaveBeenLastCalledWith(expect.objectContaining({ start_at: '2026-07-01T00:00', end_at: '2026-07-02T00:00' }))
    await act(async () => { setPreviewValue({ matched_count: 3, filter_summary: {}, snapshot_max_id: 9, filter_hash: 'b'.repeat(64), confirmation_token: 'tok', expires_at: '2026-07-16T00:05:00Z' }) })
    await u.click(byTest('confirm-filter-delete'))
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ start_at: '2026-07-01T00:00', end_at: '2026-07-02T00:00' }))
  })

  it('blocks zero-match deletion and explains why', async () => {
    await renderUser(<FilterDeleteDialog show initialFilters={emptyEventFilters()} preview={{ matched_count: 0, filter_summary: {}, snapshot_max_id: 0, filter_hash: 'c'.repeat(64), confirmation_token: 'tok', expires_at: '2026-07-16T00:05:00Z' }} previewing={false} deleting={false} />)
    expect(byTest('confirm-filter-delete')).toBeDisabled()
    expect(byTest('confirm-disabled-reason')).toHaveTextContent('The current filters matched 0 events')
  })

  it('inherits an explicit range and its decision as the custom preset', async () => {
    await renderUser(<FilterDeleteDialog show initialFilters={{ ...emptyEventFilters(), start_at: '2026-07-01T00:00', end_at: '2026-07-02T00:00', decision: 'critical' }} preview={null} previewing={false} deleting={false} />)
    expect(byTest('range-preset-custom')).toBeChecked()
    expect(screen.getByLabelText('Start time', { selector: 'input' })).toHaveValue('2026-07-01T00:00')
    expect(byTest('delete-decision')).toHaveTextContent('Critical')
    expect(byTest('run-delete-preview')).toBeEnabled()
  })
})
