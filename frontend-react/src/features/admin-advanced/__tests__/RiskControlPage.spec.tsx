import en from '@/i18n/locales/en'
import zh from '@/i18n/locales/zh'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import RiskControlPage from '../RiskControlPage'
import { useAppStore } from '@/stores/app'
import { renderWithQuery } from '../testUtils'

const api = vi.hoisted(() => ({ config: vi.fn(), update: vi.fn(), status: vi.fn(), logs: vi.fn(), unban: vi.fn(), pause: vi.fn(), clearHashes: vi.fn(), clearSessions: vi.fn(), deleteSession: vi.fn(), testKeys: vi.fn(), all: vi.fn(), sessions: vi.fn() }))
const riskAPI = vi.hoisted(() => ({
  getConfig: api.config,
  updateConfig: api.update,
  getStatus: api.status,
  listLogs: api.logs,
  unbanUser: api.unban,
  setEndpointPaused: api.pause,
  clearFlaggedHashes: api.clearHashes,
  clearSessionBlocks: api.clearSessions,
  deleteSessionBlock: api.deleteSession,
  testAPIKeys: api.testKeys,
  listSessionBlocks: api.sessions,
}))
vi.mock('@/api/admin', () => ({ adminAPI: {
  riskControl: riskAPI,
  groups: { getAll: api.all },
  proxies: { getAll: vi.fn().mockResolvedValue([]) },
} }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const config = { enabled: true, mode: 'pre_block', text_api_mode: 'blocking', base_url: 'https://example.test', model: 'moderation', endpoints: [], timeout_ms: 3000, sample_rate: 100, all_groups: true, group_ids: [], thresholds: { sexual: 0.65, harassment: 0.98 }, blocked_keywords: [], keyword_blocking_mode: 'keyword_and_api', model_filter: { type: 'all', models: [] }, worker_count: 4, queue_size: 100, block_status: 403, block_message: 'blocked', email_on_hit: false, auto_ban_enabled: false, ban_threshold: 10, violation_window_hours: 1, retry_count: 0, hit_retention_days: 1, non_hit_retention_days: 1, session_block_enabled: false, session_block_ttl_seconds: 60 }

describe('RiskControlPage requirements', () => {
  beforeEach(() => {
    vi.clearAllMocks(); api.config.mockResolvedValue(config); api.status.mockResolvedValue({ process_status: 'running', queue_length: 0, queue_size: 100, processed: 0 }); api.all.mockResolvedValue([])
    api.logs.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 1 }); api.sessions.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 1 }); api.update.mockImplementation(async payload => ({ ...config, ...payload }))
    api.deleteSession.mockResolvedValue({ deleted: true }); api.clearSessions.mockResolvedValue({ deleted: 2 }); api.unban.mockResolvedValue({ status: 'active' }); api.testKeys.mockResolvedValue({ items: [], audit_result: null })
  })
  // Boundary: incomplete list payloads must render an empty workspace, not crash the route.
  it('keeps the workspace usable when list payloads omit collections', async () => {
    api.config.mockResolvedValue({})
    api.all.mockResolvedValue({})
    api.status.mockResolvedValue({})
    api.logs.mockResolvedValue({})
    api.sessions.mockResolvedValue({})
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(api.update).not.toHaveBeenCalled()
  })
  // Opening every risk tab must yield a real label in each language. Switching
  // across the dialog boundary and back must never write configuration.
  it('resolves all visible moderation tab labels in English and Chinese', async () => {
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    const keys = screen.getAllByRole('tab').map(tab => tab.textContent!).filter(key => key.startsWith('admin.riskControl.'))
    expect(keys.length).toBeGreaterThanOrEqual(6)
    for (const key of keys) {
      for (const messages of [en, zh]) {
        expect(key.split('.').reduce<unknown>((current, part) => (current as Record<string, unknown>)[part], messages), key).toEqual(expect.stringMatching(/\S/))
      }
    }
    expect(api.update).not.toHaveBeenCalled()
  })
  // Ownership: runtime and record filters live independently; tab changes neither save config nor reset filters.
  it('retains record filters across tab switches without saving', async () => {
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'workspace.auditRecords' }))
    const search = await screen.findByLabelText('admin.riskControl.filters.search')
    fireEvent.change(search, { target: { value: 'request-42' } })
    fireEvent.click(screen.getByRole('tab', { name: 'workspace.riskControl' }))
    fireEvent.click(screen.getByRole('tab', { name: 'workspace.auditRecords' }))
    expect(screen.getByLabelText('admin.riskControl.filters.search')).toHaveValue('request-42')
    expect(api.update).not.toHaveBeenCalled()
  })
  // Success/boundary: percentages convert to fractions and include/exclude model scope is preserved.
  it('saves model include scope and edited thresholds', async () => {
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.scope' }))
    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.modelFilterInclude' }))
    const modelInput = screen.getByPlaceholderText('admin.accounts.enterCustomModelName')
    fireEvent.change(modelInput, { target: { value: 'gpt-5.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'admin.accounts.addModel' }))
    fireEvent.change(modelInput, { target: { value: 'gpt-5.4' } })
    fireEvent.click(screen.getByRole('button', { name: 'admin.accounts.addModel' }))
    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.riskThresholds' }))
    const threshold = document.querySelector<HTMLInputElement>('[data-test="risk-threshold-sexual"]')!
    fireEvent.change(threshold, { target: { value: '72' } })
    fireEvent.click(screen.getByTestId('risk-save-config'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ model_filter: { type: 'include', models: ['gpt-5.5', 'gpt-5.4'] }, thresholds: expect.objectContaining({ sexual: 0.72 }) })))
  })
  // Success/side effect: input-key testing is independent of saving the key pool.
  it('tests input keys without saving configuration', async () => {
    api.testKeys.mockResolvedValue({ items: [] })
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    fireEvent.change(screen.getByLabelText('admin.riskControl.apiKeys'), { target: { value: 'sk-input' } })
    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.testInputApiKeys' }))
    await waitFor(() => expect(api.testKeys).toHaveBeenCalledWith({
      api_keys: ['sk-input'], base_url: 'https://example.test', model: 'moderation',
      timeout_ms: 3000, proxy_id: 0, prompt: '', images: [],
    }))
    expect(api.update).not.toHaveBeenCalled()
  })
  // Success: individual key deletion is hash-based and independent of replacement input.
  it('deletes a selected stored key by hash without replacing remaining keys', async () => {
    api.config.mockResolvedValue({ ...config, api_key_count: 2, api_key_statuses: [{ index: 0, key_hash: 'hash-1', masked: 'sk-***1', status: 'active', failure_count: 0, success_count: 1, configured: true }] })
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    fireEvent.click(screen.getByLabelText('admin.riskControl.deleteApiKey'))
    fireEvent.click(screen.getByTestId('risk-save-config'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ delete_api_key_hashes: ['hash-1'], clear_api_key: false })))
    expect(api.update.mock.calls[0]![0].api_keys).toBeUndefined()
  })
  // Failure/boundary: replace without input must not erase the key pool.
  it('rejects replacement mode without keys and keeps the editor open', async () => {
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    fireEvent.click(screen.getByText('admin.riskControl.apiKeysModeReplace'))
    fireEvent.click(screen.getByTestId('risk-save-config'))
    await waitFor(() => expect(screen.getByTestId('risk-save-config')).not.toHaveAttribute('aria-busy', 'true'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(api.update).not.toHaveBeenCalled()
  })

  // Failure: the load error is surfaced without submitting the fallback configuration.
  it('surfaces an initial configuration load failure without writing', async () => {
    const showError = vi.spyOn(useAppStore.getState(), 'showError')
    api.config.mockRejectedValueOnce(new Error('offline'))
    renderWithQuery(<RiskControlPage />)
    await waitFor(() => expect(showError).toHaveBeenCalledWith('offline'))
    expect(await screen.findByText('admin.riskControl.openSettings')).toBeInTheDocument()
    expect(api.update).not.toHaveBeenCalled()
  })

  // Boundary: include/exclude scopes require at least one model before any write.
  it('rejects an empty model include scope without saving', async () => {
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.scope' }))
    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.modelFilterInclude' }))
    fireEvent.click(screen.getByTestId('risk-save-config'))
    await waitFor(() => expect(screen.getByTestId('risk-save-config')).not.toHaveAttribute('aria-busy', 'true'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(api.update).not.toHaveBeenCalled()
  })

  // Failure: a rejected save retains both the edited draft and the open editor.
  it('retains the draft and open editor after a failed save', async () => {
    api.update.mockRejectedValueOnce(new Error('save unavailable'))
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    const model = screen.getByPlaceholderText('omni-moderation-latest')
    fireEvent.change(model, { target: { value: 'draft-model' } })
    fireEvent.click(screen.getByTestId('risk-save-config'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ model: 'draft-model' })))
    await waitFor(() => expect(screen.getByTestId('risk-save-config')).not.toHaveAttribute('aria-busy', 'true'))
    expect(model).toHaveValue('draft-model')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  // Success/failure distinction: a missing session still refreshes authoritative lists without claiming deletion.
  it('refreshes session state after a not-found deletion without saving config', async () => {
    const block = { id: 1, block_key: 'session-key', session_id: 'session-1', user_email: 'user@example.com', api_key_name: 'key', created_at: '2026-01-01T00:00:00Z', expires_at: '2027-01-01T00:00:00Z' }
    api.sessions.mockResolvedValue({ items: [block], total: 1, page: 1, page_size: 20, pages: 1 })
    api.deleteSession.mockResolvedValueOnce({ deleted: false })
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.sessionBlocks' }))
    fireEvent.click(await screen.findByRole('button', { name: 'admin.riskControl.deleteSessionBlock' }))
    await waitFor(() => expect(api.deleteSession).toHaveBeenCalledExactlyOnceWith('session-key'))
    await waitFor(() => expect(api.sessions.mock.calls.length).toBeGreaterThanOrEqual(3))
    expect(api.update).not.toHaveBeenCalled()
    expect(screen.getByText('session-1')).toBeInTheDocument()
  })

  // Cancellation/forbidden side effect: declining the confirmation cannot clear sessions or config.
  it('does not clear session blocks when confirmation is cancelled', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    api.sessions.mockResolvedValue({ items: [{ id: 1, block_key: 'session-key', session_id: 'session-1', created_at: '2026-01-01T00:00:00Z', expires_at: '2027-01-01T00:00:00Z' }], total: 1, page: 1, page_size: 20, pages: 1 })
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.sessionBlocks' }))
    fireEvent.click(await screen.findByRole('button', { name: 'admin.riskControl.clearSessionBlocks' }))
    expect(confirm).toHaveBeenCalledWith('admin.riskControl.clearSessionBlocksConfirm')
    expect(api.clearSessions).not.toHaveBeenCalled()
    expect(api.update).not.toHaveBeenCalled()
  })

  // Only an auto-banned, disabled user is eligible; success updates that user's rows and removes the action.
  it('unbans only eligible disabled users and leaves unrelated records unchanged', async () => {
    const banned = { id: 1, user_id: 7, user_email: 'banned@example.com', user_status: 'disabled', auto_banned: true, action: 'block', flagged: true, created_at: '2026-01-01T00:00:00Z' }
    const other = { ...banned, id: 2, user_id: 8, user_email: 'other@example.com' }
    api.logs.mockResolvedValue({ items: [banned, other], total: 2, page: 1, page_size: 20, pages: 1 })
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'workspace.auditRecords' }))
    const buttons = await screen.findAllByRole('button', { name: 'admin.riskControl.unbanUser' })
    expect(buttons).toHaveLength(2)
    fireEvent.click(buttons[0]!)
    await waitFor(() => expect(api.unban).toHaveBeenCalledExactlyOnceWith(7))
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'admin.riskControl.unbanUser' })).toHaveLength(1))
    expect(screen.getByText('other@example.com')).toBeInTheDocument()
    expect(api.update).not.toHaveBeenCalled()
  })

  // Boundary: a persisted endpoint needs configured/input keys before a test; an endpoint pool cannot become empty.
  it('blocks keyless endpoint tests and deletion of the last endpoint', async () => {
    const endpoint = { id: 'saved', name: 'Primary', enabled: true, priority: 1, base_url: 'https://example.test', model: 'moderation', proxy_id: null, api_key_configured: false, api_key_count: 0, timeout_ms: 3000, cooldown_seconds: 60, failure_threshold: 1, manual_paused: false, runtime: { status: 'healthy', failure_count: 0, last_error: '', half_open: false } }
    api.config.mockResolvedValue({ ...config, endpoints: [endpoint] })
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.endpointPool.test' }))
    expect(api.testKeys).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'admin.riskControl.endpointPool.delete' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'admin.riskControl.endpointPool.moveUp' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'admin.riskControl.endpointPool.moveDown' })).toBeDisabled()
  })

  // Trust boundary: non-images and files above 8 MiB never enter the outbound audit-test payload.
  it('sends only readable images within the size limit', async () => {
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    fireEvent.change(screen.getByLabelText('admin.riskControl.apiKeys'), { target: { value: 'sk-input' } })
    const valid = new File(['png'], 'valid.png', { type: 'image/png' })
    const oversized = new File([new Uint8Array(8 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' })
    const text = new File(['text'], 'notes.txt', { type: 'text/plain' })
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files: [valid, oversized, text] } })
    await waitFor(() => expect(document.querySelectorAll('img').length).toBe(1))
    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.testInputApiKeys' }))
    await waitFor(() => expect(api.testKeys).toHaveBeenCalledWith(expect.objectContaining({ images: ['data:image/png;base64,cG5n'] })))
    expect(api.update).not.toHaveBeenCalled()
  })
})
