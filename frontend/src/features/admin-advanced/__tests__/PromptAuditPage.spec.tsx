import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import PromptAuditPage from '../PromptAuditPage'
import { renderWithQuery } from '../testUtils'

const api = vi.hoisted(() => ({ config: vi.fn(), update: vi.fn(), probe: vi.fn(), runtime: vi.fn(), events: vi.fn(), event: vi.fn(), delete: vi.fn(), batchDelete: vi.fn(), previewDelete: vi.fn(), deleteByFilter: vi.fn(), all: vi.fn() }))
const promptAPI = vi.hoisted(() => ({
  getConfig: api.config,
  updateConfig: api.update,
  probeEndpoint: api.probe,
  getRuntime: api.runtime,
  listEvents: api.events,
  getEvent: api.event,
  deleteEvent: api.delete,
  batchDeleteEvents: api.batchDelete,
  previewDelete: api.previewDelete,
  deleteEventsByFilter: api.deleteByFilter,
  listGroups: api.all,
}))
vi.mock('@/features/prompt-audit/api', () => ({ default: promptAPI, promptAuditAPI: promptAPI }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: Record<string, unknown>) => values?.count === undefined ? key : `${key}:${values.count}`, i18n: { language: 'en', resolvedLanguage: 'en' } }) }))
const config = { enabled: true, blocking_enabled: false, store_pass_events: false, effective_mode: 'async_audit', strategy: 'priority', worker_count: 4, queue_capacity: 100, scanners: [], all_groups: true, group_ids: [], endpoints: [], config_version: 3, updated_at: '', change_summary: '' }
const event = { id: 9, snapshot: { request_id: 'req-9', user_email: 'u@example.test', model: 'gpt', full_prompt: 'bounded', redacted_preview: 'bounded', full_prompt_truncated: false }, decision: 'flag', risk_level: 'medium', action: 'Warn', categories: [], issue_summaries: [], latency_ms: 1, created_at: '2026-01-01T00:00:00Z' }

const runtime = { process_status: 'running', effective_mode: 'async_audit', expected_config_version: 3, active_config_version: 3, worker_active: 1, worker_total: 4, queue_capacity: 100, queue: { staging: 0, queued: 0, processing: 0, retry: 0, done: 5, failed: 0, active: 0 }, processed_total: 5, failed_total: 0, enqueued_total: 5, dropped_total: 0, extraction_attempted: 0, extraction_succeeded: 0, extraction_empty: 0, extraction_failed: 0, database_status: 'ok', redis_status: 'ok', endpoints: {}, guard_metrics: { total: 0, allowed: 0, flagged: 0, blocked: 0, unavailable: 0, invalid: 0, timeouts: 0, failovers: 0, bulkhead_full: 0, record_failed: 0 } }
const byTest = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`)!
describe('PromptAuditPage deletion scope', () => {
  beforeEach(() => {
    vi.clearAllMocks(); api.config.mockResolvedValue(config); api.runtime.mockResolvedValue(runtime); api.all.mockResolvedValue([])
    api.events.mockResolvedValue({ items: [event], total: 1, page: 1, page_size: 20, pages: 1 })
    api.previewDelete.mockResolvedValue({ matched_count: 12, snapshot_max_id: 50, filter_hash: 'hash', confirmation_token: 'confirmation', expires_at: '2026-01-01T00:00:00Z' })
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
  it('keeps the audit tabs available when runtime details are incomplete', async () => {
    api.runtime.mockResolvedValue({})
    renderWithQuery(<PromptAuditPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.promptAudit.tabs.events' }))
    expect(screen.getByRole('tab', { name: 'admin.promptAudit.tabs.events' })).toBeVisible()
    expect(api.delete).not.toHaveBeenCalled()
  })
  it('binds filter deletion to the preview snapshot and confirmation token', async () => {
    renderWithQuery(<PromptAuditPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.promptAudit.tabs.events' }))
    const keyword = await screen.findByLabelText('admin.promptAudit.events.keyword')
    fireEvent.change(keyword, { target: { value: 'needle' } })
    expect(keyword).toHaveValue('needle')
    fireEvent.click(screen.getByText('common.search'))
    await waitFor(() => expect(api.events).toHaveBeenLastCalledWith(expect.objectContaining({ keyword: 'needle' }), 1, 20))
    await screen.findByText('u@example.test')
    fireEvent.click(screen.getByText('admin.promptAudit.events.deleteByFilter'))
    await screen.findByRole('dialog', { name: 'admin.promptAudit.events.filterDeleteDialogTitle' })
    fireEvent.click(screen.getByText('admin.promptAudit.events.filterDeletePreviewAction'))
    await screen.findByText('admin.promptAudit.events.filterDeleteCount:12')
    fireEvent.click(screen.getByRole('button', { name: 'admin.promptAudit.events.confirmFilterDelete' }))
    await waitFor(() => expect(api.deleteByFilter).toHaveBeenCalledWith(expect.objectContaining({ keyword: 'needle' }), expect.objectContaining({ snapshot_max_id: 50, filter_hash: 'hash', confirmation_token: 'confirmation' })))
  })
  // Boundary: deleting one ID uses the single endpoint; batch deletion never silently widens to a filter.
  it('keeps single and batch deletion scoped to selected IDs', async () => {
    api.delete.mockResolvedValue({ deleted_events: 1 })
    renderWithQuery(<PromptAuditPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.promptAudit.tabs.events' }))
    await screen.findByText('u@example.test')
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
    await screen.findByText('u@example.test')
    fireEvent.click(screen.getByText('admin.promptAudit.events.deleteByFilter'))
    await screen.findByRole('dialog', { name: 'admin.promptAudit.events.filterDeleteDialogTitle' })
    fireEvent.click(screen.getByText('admin.promptAudit.events.filterDeletePreviewAction'))
    await waitFor(() => expect(api.previewDelete).toHaveBeenCalled())
    expect(screen.queryByTestId('prompt-confirm-filter-delete')).not.toBeInTheDocument()
    expect(api.deleteByFilter).not.toHaveBeenCalled()
  })

  it('loads config, runtime, groups and events independently despite a runtime failure', async () => {
    api.runtime.mockRejectedValueOnce(new Error('runtime offline'))
    renderWithQuery(<PromptAuditPage />)
    await waitFor(() => expect(api.events).toHaveBeenCalledTimes(1))
    expect(api.config).toHaveBeenCalledTimes(1); expect(api.runtime).toHaveBeenCalledTimes(1); expect(api.all).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('runtime offline')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'admin.promptAudit.tabs.config' })).toBeInTheDocument()
    expect(api.update).not.toHaveBeenCalled()
  })

  it('keeps configuration and events in fixed tabs and preserves the draft between them', async () => {
    renderWithQuery(<PromptAuditPage />)
    const configTab = await screen.findByRole('tab', { name: 'admin.promptAudit.tabs.config' })
    expect(screen.getByRole('tab', { name: 'admin.promptAudit.tabs.events' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByTestId('save-config')).not.toBeInTheDocument()
    fireEvent.click(configTab)
    const storePass = byTest('store-pass-toggle')
    fireEvent.click(storePass)
    expect(storePass).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('tab', { name: 'admin.promptAudit.tabs.events' }))
    fireEvent.click(configTab)
    expect(byTest('store-pass-toggle')).toHaveAttribute('aria-checked', 'true')
    expect(api.update).not.toHaveBeenCalled(); expect(api.config).toHaveBeenCalledTimes(1)
  })

  it('requires confirmation for blocking and disables blocking when auditing is turned off', async () => {
    renderWithQuery(<PromptAuditPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.promptAudit.tabs.config' }))
    const blocking = byTest('blocking-toggle')
    fireEvent.click(blocking)
    expect(blocking).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(await screen.findByText('admin.promptAudit.blockingConfirm.confirm'))
    expect(blocking).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(byTest('enabled-toggle'))
    expect(byTest('enabled-toggle')).toHaveAttribute('aria-checked', 'false')
    expect(blocking).toHaveAttribute('aria-checked', 'false')
    expect(blocking).toBeDisabled()
    expect(api.update).not.toHaveBeenCalled()
  })

  it('uses native labeled switches and a fixed save surface outside the scrolling panel', async () => {
    renderWithQuery(<PromptAuditPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.promptAudit.tabs.config' }))
    const switches = screen.getAllByRole('switch')
    expect(switches).toHaveLength(3)
    expect(switches.every(item => item.hasAttribute('aria-label'))).toBe(true)
    const saveBar = byTest('prompt-save-bar')
    expect(saveBar).toHaveClass('workspace-fixed', 'card')
    expect(saveBar).not.toHaveClass('fixed')
    expect(saveBar.parentElement).toBe(document.querySelector('.workspace-page'))
    expect(saveBar.querySelector('[data-test="save-config"]')).toBeInTheDocument()
  })

  it('prevents the switch label default action and updates the draft without saving', async () => {
    renderWithQuery(<PromptAuditPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.promptAudit.tabs.config' }))
    const button = byTest('store-pass-toggle')
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    fireEvent(button, click)
    expect(click.defaultPrevented).toBe(true)
    expect(button).toHaveAttribute('aria-checked', 'true')
    expect(api.update).not.toHaveBeenCalled()
  })

  it('mints a confirmation token for one-click filter deletion without a manual preview', async () => {
    renderWithQuery(<PromptAuditPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.promptAudit.tabs.events' }))
    await screen.findByText('u@example.test')
    fireEvent.click(screen.getByText('admin.promptAudit.events.deleteByFilter'))
    await screen.findByRole('dialog', { name: 'admin.promptAudit.events.filterDeleteDialogTitle' })
    expect(api.previewDelete).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'admin.promptAudit.events.confirmFilterDelete' }))
    await waitFor(() => expect(api.previewDelete).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(api.deleteByFilter).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ snapshot_max_id: 50, confirmation_token: 'confirmation' })))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'admin.promptAudit.events.filterDeleteDialogTitle' })).not.toBeInTheDocument())
  })
  it('reports real probe progress/results and invalidates filter confirmation when filters change', async () => {
    const endpoint = { id: 'guard-1', name: 'Guard One', protocol: 'openai_compatible', base_url: 'http://127.0.0.1:8000', model: 'guard-model', timeout_ms: 3000, input_limit: 4000, enabled: true, has_token: true, token_status: 'configured' }
    api.config.mockResolvedValue({ ...config, endpoints: [endpoint] })
    api.probe.mockResolvedValue({ ok: true, status: 'ok', http_status: 200, latency_ms: 12, message: 'probe-ok' })
    renderWithQuery(<PromptAuditPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.promptAudit.tabs.config' }))
    fireEvent.click(await screen.findByText('admin.promptAudit.pool.probe'))
    await waitFor(() => expect(api.probe).toHaveBeenCalledWith(expect.objectContaining({ id: 'guard-1' })))
    expect(await screen.findByText(/probe-ok/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: 'admin.promptAudit.tabs.events' }))
    await screen.findByText('u@example.test')
    fireEvent.click(screen.getByText('admin.promptAudit.events.deleteByFilter'))
    await screen.findByRole('dialog', { name: 'admin.promptAudit.events.filterDeleteDialogTitle' })
    expect(api.previewDelete).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('admin.promptAudit.events.filterDeletePreviewAction'))
    expect(await screen.findByText('admin.promptAudit.events.filterDeleteCount:12')).toBeInTheDocument()
    fireEvent.click(byTest('range-preset-30d'))
    await waitFor(() => expect(screen.queryByText('admin.promptAudit.events.filterDeleteCount:12')).not.toBeInTheDocument())
    expect(byTest('delete-preview-empty')).toBeInTheDocument()
  })

  it('executes single, selected-batch, and preview-confirmed filter deletion flows', async () => {
    const second = { ...event, id: 10, snapshot: { ...event.snapshot, user_email: 'v@example.test' } }
    api.events.mockResolvedValue({ items: [event, second], total: 2, page: 1, page_size: 20, pages: 1 })
    api.delete.mockResolvedValue({ deleted_events: 1 })
    api.batchDelete.mockResolvedValue({ deleted_events: 2 })
    renderWithQuery(<PromptAuditPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.promptAudit.tabs.events' }))
    await screen.findByText('v@example.test')

    const firstRow = document.querySelector<HTMLElement>('[data-test="event-9"]')!
    fireEvent.click(within(firstRow).getByText('common.delete'))
    expect(await screen.findByText('admin.promptAudit.events.deleteConfirmMessage:1')).toBeInTheDocument()
    fireEvent.click(screen.getAllByText('common.delete').at(-1)!)
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith(9))
    await screen.findByText('v@example.test')

    fireEvent.click(document.querySelector('[data-test="event-9"] input[type="checkbox"]') as HTMLElement)
    fireEvent.click(document.querySelector('[data-test="event-10"] input[type="checkbox"]') as HTMLElement)
    const bulkBar = document.querySelector<HTMLElement>('[data-test="prompt-events-bulk-actions"]')!
    expect(bulkBar).toHaveTextContent('admin.promptAudit.events.selectedCount:2')
    expect(within(bulkBar).getByText('admin.promptAudit.events.deleteSelected:2')).toBeInTheDocument()
    expect(document.querySelector('.event-actions')?.textContent).not.toContain('admin.promptAudit.events.deleteSelected')
    fireEvent.click(within(bulkBar).getByText('admin.promptAudit.events.clearSelection'))
    expect(document.querySelector('[data-test="prompt-events-bulk-actions"]')).toBeNull()
    fireEvent.click(document.querySelector('[data-test="event-9"] input[type="checkbox"]') as HTMLElement)
    fireEvent.click(document.querySelector('[data-test="event-10"] input[type="checkbox"]') as HTMLElement)
    fireEvent.click(screen.getByText('admin.promptAudit.events.deleteSelected:2'))
    expect(await screen.findByText('admin.promptAudit.events.deleteConfirmMessage:2')).toBeInTheDocument()
    fireEvent.click(screen.getAllByText('common.delete').at(-1)!)
    await waitFor(() => expect(api.batchDelete).toHaveBeenCalledWith([9, 10]))

    fireEvent.click(screen.getByText('admin.promptAudit.events.deleteByFilter'))
    await screen.findByRole('dialog', { name: 'admin.promptAudit.events.filterDeleteDialogTitle' })
    fireEvent.click(screen.getByText('admin.promptAudit.events.filterDeletePreviewAction'))
    expect(await screen.findByText('admin.promptAudit.events.filterDeleteCount:12')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'admin.promptAudit.events.confirmFilterDelete' }))
    await waitFor(() => expect(api.deleteByFilter).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ snapshot_max_id: 50, filter_hash: 'hash', confirmation_token: 'confirmation' })))
  })

  it('sends an edited endpoint secret once and clears plaintext after save', async () => {
    api.config.mockResolvedValue({ ...config, endpoints: [{ id: 'guard-1', name: 'Guard One', protocol: 'openai_compatible', base_url: 'http://127.0.0.1:8000', model: 'guard-model', timeout_ms: 3000, input_limit: 4000, enabled: true, has_token: true, token_status: 'configured' }] })
    api.update.mockResolvedValue({ ...config, config_version: 4, endpoints: [{ id: 'guard-1', name: 'Guard One', protocol: 'openai_compatible', base_url: 'http://127.0.0.1:8000', model: 'guard-model', timeout_ms: 3000, input_limit: 4000, enabled: true, has_token: true, token_status: 'configured' }] })
    renderWithQuery(<PromptAuditPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'admin.promptAudit.tabs.config' }))
    fireEvent.click(await screen.findByText('common.edit'))
    fireEvent.change(screen.getByLabelText('admin.promptAudit.pool.apiKey'), { target: { value: 'PENDING_SECRET_CANARY' } })
    fireEvent.click(byTest('save-endpoint'))
    fireEvent.click(byTest('save-config'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ endpoints: [expect.objectContaining({ token: 'PENDING_SECRET_CANARY', clear_token: false })] })))
    await waitFor(() => expect(screen.queryByDisplayValue('PENDING_SECRET_CANARY')).not.toBeInTheDocument())
    expect(document.body).not.toHaveTextContent('PENDING_SECRET_CANARY')
  })
})
