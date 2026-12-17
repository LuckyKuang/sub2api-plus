import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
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

describe('Prompt Audit event details (Vue parity)', () => {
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

describe('Prompt Audit event workspace (Vue parity)', () => {
  function props(overrides: Record<string, unknown> = {}) {
    return {
      events: [event(), event({ id: 12 })], total: 42, page: 2, pageSize: 20,
      filters: emptyEventFilters(), selectedIds: [] as number[], loading: false, error: '',
      onFiltersChange: vi.fn(), onSearch: vi.fn(), onSelection: vi.fn(), onPage: vi.fn(),
      onPageSize: vi.fn(), onView: vi.fn(), onDelete: vi.fn(), onBatchDelete: vi.fn(), onPreviewDelete: vi.fn(),
      ...overrides,
    }
  }

  it('emits detached search/reset filters and disables destructive actions without a selection', async () => {
    const u = userEvent.setup()
    const callbacks = props()
    await renderUser(<EventWorkspace {...callbacks} />)
    expect(screen.getByRole('button', { name: 'Delete selected (0)' })).toBeDisabled()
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
})
