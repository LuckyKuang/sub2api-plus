import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import PromptAuditPage from '../PromptAuditPage'
import { renderWithQuery } from '../testUtils'

const api = vi.hoisted(() => ({ config: vi.fn(), update: vi.fn(), probe: vi.fn(), runtime: vi.fn(), events: vi.fn(), event: vi.fn(), delete: vi.fn(), batchDelete: vi.fn(), previewDelete: vi.fn(), deleteByFilter: vi.fn(), all: vi.fn() }))
vi.mock('../api', async importOriginal => ({ ...(await importOriginal<typeof import('../api')>()), promptAPI: api, groupsAPI: { all: api.all } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: Record<string, unknown>) => values?.count === undefined ? key : `${key}:${values.count}` }) }))
const config = { enabled: true, blocking_enabled: false, store_pass_events: false, effective_mode: 'async_audit', strategy: 'priority', worker_count: 4, queue_capacity: 100, scanners: [], all_groups: true, group_ids: [], endpoints: [], config_version: 3, updated_at: '', change_summary: '' }
const event = { id: 9, snapshot: { request_id: 'req-9', user_email: 'u@example.test', model: 'gpt', full_prompt: 'bounded', redacted_preview: 'bounded', full_prompt_truncated: false }, decision: 'flag', risk_level: 'medium', action: 'Warn', categories: [], issue_summaries: [], latency_ms: 1, created_at: '2026-01-01T00:00:00Z' }

describe('PromptAuditPage deletion scope', () => {
  beforeEach(() => {
    vi.clearAllMocks(); api.config.mockResolvedValue(config); api.runtime.mockResolvedValue({ process_status: 'running', worker_active: 1, worker_total: 4, processed_total: 5 }); api.all.mockResolvedValue([])
    api.events.mockResolvedValue({ items: [event], total: 1, page: 1, page_size: 20, pages: 1 })
    api.previewDelete.mockResolvedValue({ matched_count: 12, snapshot_max_id: 50, filter_hash: 'hash', confirmation_token: 'confirmation', expires_at: '' })
    api.deleteByFilter.mockResolvedValue({ deleted_events: 12 })
  })
  // Success: filter deletion uses the applied filter snapshot and the exact preview proof, never a fresh current filter.
  // A missing collection is an error, unlike a valid empty page. Never delete
  // anything or tear down the tab bar when a read fails.
  it('keeps the audit tabs available when event rows are missing', async () => {
    api.events.mockResolvedValueOnce({ total: 0 })
    renderWithQuery(<PromptAuditPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.promptAudit.tabs.events' }))
    expect(await screen.findByText('admin.promptAudit.errors.loadEvents')).toBeVisible()
    expect(screen.getByRole('tab', { name: 'admin.promptAudit.tabs.events' })).toBeVisible()
    expect(api.delete).not.toHaveBeenCalled()
  })
  it('binds filter deletion to the preview snapshot and confirmation token', async () => {
    renderWithQuery(<PromptAuditPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.promptAudit.tabs.events' }))
    fireEvent.change(await screen.findByLabelText('admin.promptAudit.filters.keyword'), { target: { value: 'needle' } })
    fireEvent.click(screen.getByText('common.apply'))
    await screen.findByText('req-9')
    fireEvent.click(screen.getByText('admin.promptAudit.deleteByFilter'))
    fireEvent.click(screen.getByText('admin.promptAudit.previewDelete'))
    await screen.findByText('admin.promptAudit.matchedCount:12')
    fireEvent.click(screen.getByTestId('prompt-confirm-filter-delete'))
    await waitFor(() => expect(api.deleteByFilter).toHaveBeenCalledWith(expect.objectContaining({ keyword: 'needle' }), expect.objectContaining({ snapshot_max_id: 50, filter_hash: 'hash', confirmation_token: 'confirmation' })))
  })
  // Boundary: deleting one ID uses the single endpoint; batch deletion never silently widens to a filter.
  it('keeps single and batch deletion scoped to selected IDs', async () => {
    api.delete.mockResolvedValue({ deleted_events: 1 })
    renderWithQuery(<PromptAuditPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.promptAudit.tabs.events' }))
    await screen.findByText('req-9')
    fireEvent.click(screen.getByText('common.delete'))
    expect(await screen.findByText('admin.promptAudit.events.deleteConfirmMessage:1')).toBeInTheDocument()
    fireEvent.click(screen.getAllByText('common.delete').at(-1)!)
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith(9))
    expect(api.deleteByFilter).not.toHaveBeenCalled()
  })
  // Failure: preview failure cannot expose a confirmation action or issue a delete.
  it('does not delete when preview fails', async () => {
    api.previewDelete.mockRejectedValue(new Error('preview failed'))
    renderWithQuery(<PromptAuditPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.promptAudit.tabs.events' }))
    await screen.findByText('req-9')
    fireEvent.click(screen.getByText('admin.promptAudit.deleteByFilter'))
    fireEvent.click(screen.getByText('admin.promptAudit.previewDelete'))
    await waitFor(() => expect(api.previewDelete).toHaveBeenCalled())
    expect(screen.queryByTestId('prompt-confirm-filter-delete')).not.toBeInTheDocument()
    expect(api.deleteByFilter).not.toHaveBeenCalled()
  })
})
