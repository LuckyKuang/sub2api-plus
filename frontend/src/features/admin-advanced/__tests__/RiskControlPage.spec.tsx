import en from '@/i18n/locales/en'
import zh from '@/i18n/locales/zh'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import RiskControlPage from '../RiskControlPage'
import { useAppStore } from '@/stores/app'
import { renderWithQuery } from '../testUtils'

const api = vi.hoisted(() => ({ config: vi.fn(), update: vi.fn(), status: vi.fn(), logs: vi.fn(), unban: vi.fn(), pause: vi.fn(), clearHashes: vi.fn(), deleteHash: vi.fn(), clearSessions: vi.fn(), deleteSession: vi.fn(), testKeys: vi.fn(), all: vi.fn(), sessions: vi.fn() }))
const riskAPI = vi.hoisted(() => ({
  getConfig: api.config,
  updateConfig: api.update,
  getStatus: api.status,
  listLogs: api.logs,
  unbanUser: api.unban,
  setEndpointPaused: api.pause,
  clearFlaggedHashes: api.clearHashes,
  deleteFlaggedHash: api.deleteHash,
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
    api.deleteSession.mockResolvedValue({ deleted: true }); api.clearSessions.mockResolvedValue({ deleted: 2 }); api.unban.mockResolvedValue({ status: 'active' }); api.testKeys.mockResolvedValue({ items: [], audit_result: null }); api.deleteHash.mockResolvedValue({ deleted: true }); api.clearHashes.mockResolvedValue({ deleted: 3 }); api.pause.mockResolvedValue(config)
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
      fireEvent.click(screen.getByRole('tab', { name: key }))
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    }
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(api.update).not.toHaveBeenCalled()
    expect(api.deleteHash).not.toHaveBeenCalled()
  })
  // Observe-mode runtime labels/counts describe asynchronous processing;
  // pre-block synchronous metrics must not leak into that mode.
  it('describes observe workers as asynchronous record processing', async () => {
    api.status.mockResolvedValue({ process_status: 'running', mode: 'observe', queue_length: 2, queue_size: 32768, processed: 12 })
    renderWithQuery(<RiskControlPage />)
    expect(await screen.findByText('admin.riskControl.workerStatusHint')).toBeVisible()
    expect(screen.queryByText('admin.riskControl.preBlockSyncStatus')).not.toBeInTheDocument()
    expect(screen.getByText('12')).toBeVisible()
    expect(screen.getByText('2 / 32,768')).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: 'workspace.auditRecords' }))
    expect(screen.getByText('admin.riskControl.records')).toBeVisible()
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

  // Boundary: keyword strategy notices, group filtering and model exclusion must round-trip together.
  it('applies keyword strategy, group filtering and excluded model scope on save', async () => {
    api.all.mockResolvedValue([
      { id: 1, name: 'Alpha Group', platform: 'openai', status: 'active' },
      { id: 2, name: 'Beta Group', platform: 'anthropic', status: 'active' },
    ])
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.keywords' }))
    expect(screen.getByText('admin.riskControl.blockedKeywordsPreBlockHint')).toBeVisible()
    fireEvent.click(screen.getByText('admin.riskControl.keywordModeApiOnly'))
    expect(screen.getByText('admin.riskControl.keywordModeApiOnlyNotice')).toBeVisible()
    expect(screen.getByPlaceholderText('admin.riskControl.blockedKeywordsPlaceholder')).toBeDisabled()
    fireEvent.click(screen.getByText('admin.riskControl.keywordModeKeywordOnly'))
    expect(screen.getByText('admin.riskControl.keywordModeKeywordOnlyNotice')).toBeVisible()
    fireEvent.change(screen.getByPlaceholderText('admin.riskControl.blockedKeywordsPlaceholder'), { target: { value: 'bad\nworse' } })

    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.scope' }))
    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.selectedGroups' }))
    const search = screen.getByPlaceholderText('admin.riskControl.searchGroups')
    fireEvent.change(search, { target: { value: 'beta' } })
    expect(screen.getByText('Beta Group')).toBeVisible()
    expect(screen.queryByText('Alpha Group')).not.toBeInTheDocument()
    fireEvent.change(search, { target: { value: 'missing' } })
    expect(screen.getByText('admin.riskControl.noGroups')).toBeVisible()
    fireEvent.change(search, { target: { value: '' } })
    fireEvent.click(screen.getByText('Beta Group'))

    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.modelFilterExclude' }))
    const modelInput = screen.getByPlaceholderText('admin.accounts.enterCustomModelName')
    for (const model of ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7']) {
      fireEvent.change(modelInput, { target: { value: model } })
      fireEvent.click(screen.getByRole('button', { name: 'admin.accounts.addModel' }))
    }
    expect(screen.getAllByText('admin.riskControl.modelFilterExcludeSummary').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByTestId('risk-save-config'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({
      all_groups: false,
      group_ids: [2],
      keyword_blocking_mode: 'keyword_only',
      blocked_keywords: ['bad', 'worse'],
      model_filter: { type: 'exclude', models: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'] },
    })))
  })

  // Boundary: observe mode warns about keyword blocking and the policy help dialog is read-only.
  it('shows the observe-mode keyword warning and policy help matrix without writing', async () => {
    api.config.mockResolvedValue({ ...config, mode: 'observe' })
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.keywords' }))
    expect(screen.getByText('admin.riskControl.blockedKeywordsModeWarning')).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.basic' }))
    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.policyHelp.open' }))
    const dialog = await screen.findByRole('dialog', { name: 'admin.riskControl.policyHelp.title' })
    expect(within(dialog).getByText('admin.riskControl.policyHelp.summary')).toBeVisible()
    expect(within(dialog).getByText('admin.riskControl.policyHelp.globalMode')).toBeVisible()
    fireEvent.click(within(dialog).getByRole('button', { name: 'common.close' }))
    expect(screen.queryByRole('dialog', { name: 'admin.riskControl.policyHelp.title' })).not.toBeInTheDocument()
    expect(api.update).not.toHaveBeenCalled()
  })

  // Validation/cancellation/failure: only a 64-hex hash deletes; cancel and failures never claim success.
  it('validates, deletes and clears flagged hashes with cancel and failure handling', async () => {
    api.status.mockResolvedValue({ process_status: 'running', queue_length: 0, queue_size: 100, processed: 0, flagged_hash_count: 2 })
    const confirm = vi.spyOn(window, 'confirm')
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.runtime' }))
    const input = screen.getByPlaceholderText('admin.riskControl.flaggedHashPlaceholder')
    const deleteButton = screen.getByRole('button', { name: 'admin.riskControl.deleteFlaggedHash' })
    fireEvent.change(input, { target: { value: 'not-a-hash' } })
    expect(deleteButton).toBeDisabled()
    fireEvent.click(deleteButton)
    expect(api.deleteHash).not.toHaveBeenCalled()
    const validHash = 'a'.repeat(64)
    fireEvent.change(input, { target: { value: validHash } })
    fireEvent.click(deleteButton)
    await waitFor(() => expect(api.deleteHash).toHaveBeenCalledExactlyOnceWith(validHash))
    expect(input).toHaveValue('')
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'admin.riskControl.flaggedHashDeleted' })
    api.deleteHash.mockResolvedValueOnce({ deleted: false })
    fireEvent.change(input, { target: { value: validHash } })
    await waitFor(() => expect(deleteButton).toBeEnabled())
    fireEvent.click(deleteButton)
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ message: 'admin.riskControl.flaggedHashNotFound' }))
    api.deleteHash.mockRejectedValueOnce(new Error('delete unavailable'))
    fireEvent.change(input, { target: { value: validHash } })
    await waitFor(() => expect(deleteButton).toBeEnabled())
    fireEvent.click(deleteButton)
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'error', message: 'delete unavailable' }))

    const clearButton = screen.getByRole('button', { name: 'admin.riskControl.clearFlaggedHashes' })
    await waitFor(() => expect(clearButton).toBeEnabled())
    confirm.mockReturnValueOnce(false)
    fireEvent.click(clearButton)
    expect(api.clearHashes).not.toHaveBeenCalled()
    confirm.mockReturnValue(true)
    fireEvent.click(clearButton)
    await waitFor(() => expect(api.clearHashes).toHaveBeenCalledTimes(1))
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'admin.riskControl.flaggedHashesCleared' })
    api.clearHashes.mockRejectedValueOnce(new Error('clear unavailable'))
    await waitFor(() => expect(clearButton).toBeEnabled())
    fireEvent.click(clearButton)
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'error', message: 'clear unavailable' }))
    confirm.mockRestore()
  })

  // Boundary/side effect: session search, pagination, deletion and confirmed clearing refresh only on success.
  it('searches, paginates and clears session blocks with failure handling', async () => {
    const block = { id: 1, block_key: 'session-key', session_id: 'session-1', user_email: 'user@example.com', api_key_name: 'key', created_at: '2026-01-01T00:00:00Z', expires_at: '2027-01-01T00:00:00Z' }
    api.sessions.mockResolvedValue({ items: [block], total: 45, page: 1, page_size: 20, pages: 3 })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.sessionBlocks' }))
    const search = await screen.findByPlaceholderText('admin.riskControl.sessionBlockSearch')
    fireEvent.change(search, { target: { value: 'session-1' } })
    fireEvent.keyUp(search, { key: 'Enter' })
    await waitFor(() => expect(api.sessions).toHaveBeenLastCalledWith({ page: 1, page_size: 20, search: 'session-1' }))
    fireEvent.click(within(screen.getByRole('dialog').querySelector('.pagination-pages') as HTMLElement).getByText('2'))
    await waitFor(() => expect(api.sessions).toHaveBeenLastCalledWith({ page: 2, page_size: 20, search: 'session-1' }))

    api.deleteSession.mockRejectedValueOnce(new Error('delete failed'))
    fireEvent.click(screen.getAllByRole('button', { name: 'admin.riskControl.deleteSessionBlock' })[0]!)
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'error', message: 'delete failed' }))

    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.clearSessionBlocks' }))
    await waitFor(() => expect(api.clearSessions).toHaveBeenCalledTimes(1))
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'admin.riskControl.sessionBlocksCleared' })
    api.clearSessions.mockRejectedValueOnce(new Error('clear denied'))
    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.clearSessionBlocks' }))
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'error', message: 'clear denied' }))
    expect(api.update).not.toHaveBeenCalled()
    confirm.mockRestore()
  })

  // Records: filters, pagination and detail views are read-only; unban failures surface server messages.
  it('reloads filtered records, paginates, opens input detail and reports unban failure', async () => {
    const log = { id: 1, created_at: '2026-01-01T00:00:00Z', group_name: 'g', user_email: 'u@example.test', user_id: 5, api_key_name: 'k', moderation_endpoint_name: 'ep', endpoint: '/v1/messages', provider: 'openai', model: 'm', action: 'block', flagged: true, highest_category: 'sexual', highest_score: 0.9, matched_keyword: 'bad', violation_count: 1, email_sent: false, auto_banned: true, user_status: 'disabled', upstream_latency_ms: 12, queue_delay_ms: 3, input_excerpt: 'full input', input_content: 'full input detail' }
    api.logs.mockResolvedValue({ items: [log], total: 41, page: 1, page_size: 20, pages: 3 })
    api.unban.mockRejectedValueOnce(new Error('unban denied'))
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'workspace.auditRecords' }))
    const records = document.querySelector<HTMLElement>('[data-test="risk-records"]')!
    const search = within(records).getByLabelText('admin.riskControl.filters.search')
    fireEvent.change(search, { target: { value: 'req-1' } })
    fireEvent.keyUp(search, { key: 'Enter' })
    await waitFor(() => expect(api.logs).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'req-1', page: 1 })))
    fireEvent.click(within(records.querySelector('.pagination-pages') as HTMLElement).getByText('2'))
    await waitFor(() => expect(api.logs).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })))

    fireEvent.click(await screen.findByTitle('full input'))
    const dialog = await screen.findByRole('dialog', { name: 'admin.riskControl.inputDetailTitle' })
    expect(within(dialog).getByText('full input detail')).toBeVisible()
    fireEvent.click(within(dialog).getByRole('button', { name: 'common.close' }))
    expect(screen.queryByRole('dialog', { name: 'admin.riskControl.inputDetailTitle' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.unbanUser' }))
    await waitFor(() => expect(api.unban).toHaveBeenCalledExactlyOnceWith(5))
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'error', message: 'unban denied' })
    expect(api.update).not.toHaveBeenCalled()
  })

  // Endpoint pool: add/move/remove/pause/test stay draft-only until save; persisted pause writes directly.
  it('manages moderation endpoints and distinguishes draft from persisted pauses', async () => {
    const endpoint = { id: 'saved', name: 'Primary', enabled: true, priority: 1, base_url: 'https://example.test', model: 'moderation', proxy_id: null, api_key_configured: true, api_key_count: 1, timeout_ms: 3000, cooldown_seconds: 60, failure_threshold: 1, manual_paused: false, runtime: { status: 'healthy', failure_count: 0, last_error: '', half_open: false } }
    api.config.mockResolvedValue({ ...config, endpoints: [endpoint] })
    api.status.mockResolvedValue({ process_status: 'running', queue_length: 0, queue_size: 100, processed: 0, blocked_session_count: 0, api_key_statuses: [], endpoints: [endpoint] })
    api.pause.mockResolvedValue({ ...config, endpoints: [{ ...endpoint, manual_paused: true }] })
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    const pool = document.querySelector<HTMLElement>('[data-test="moderation-endpoint-pool"]')!
    fireEvent.click(within(pool).getByRole('button', { name: 'admin.riskControl.endpointPool.add' }))
    expect(within(pool).getByDisplayValue('moderation')).toBeVisible()
    expect(within(pool).getByDisplayValue('omni-moderation-latest')).toBeVisible()
    fireEvent.click(within(pool).getAllByRole('button', { name: 'admin.riskControl.endpointPool.moveUp' })[1]!)
    expect(within(pool).getAllByDisplayValue('omni-moderation-latest')).toHaveLength(1)
    fireEvent.click(within(pool).getAllByRole('button', { name: 'admin.riskControl.endpointPool.delete' })[0]!)
    expect(within(pool).getByDisplayValue('moderation')).toBeVisible()
    expect(within(pool).queryByDisplayValue('omni-moderation-latest')).not.toBeInTheDocument()

    fireEvent.click(within(pool).getAllByRole('button', { name: 'admin.riskControl.endpointPool.test' })[0]!)
    await waitFor(() => expect(api.testKeys).toHaveBeenCalledWith(expect.objectContaining({ endpoint_id: 'saved', api_keys: [] })))
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'admin.riskControl.endpointPool.testSuccess' })

    fireEvent.click(within(pool).getAllByRole('button', { name: 'admin.riskControl.endpointPool.pause' })[0]!)
    await waitFor(() => expect(api.pause).toHaveBeenCalledExactlyOnceWith('saved', true))
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'success', message: 'admin.riskControl.endpointPool.paused' })

    fireEvent.click(screen.getByTestId('risk-save-config'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ endpoints: [expect.objectContaining({ id: 'saved', priority: 1 })] })))
  })

  // API key pool: expand/delete/clear and stored-key test merging never overwrite unrelated status entries.
  it('expands API key rows, toggles deletion, clears keys and tests stored keys', async () => {
    const statuses = [
      { index: 0, key_hash: 'hash-0', masked: 'sk-***0', status: 'ok', failure_count: 0, success_count: 2, configured: true },
      { index: 1, key_hash: 'hash-1', masked: 'sk-***1', status: 'frozen', failure_count: 1, success_count: 0, configured: true },
      { index: 2, key_hash: 'hash-2', masked: 'sk-***2', status: 'error', failure_count: 2, success_count: 0, configured: true, last_error: 'rate limited' },
      { index: 3, key_hash: 'hash-3', masked: 'sk-***3', status: 'ok', failure_count: 0, success_count: 1, configured: true },
    ]
    api.config.mockResolvedValue({ ...config, api_key_configured: true, api_key_count: 4, api_key_statuses: statuses })
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    expect(screen.getByText('admin.riskControl.apiKeyHealth')).toBeVisible()
    expect(screen.getAllByText('sk-***0').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.expandApiKeyRows' }))
    expect(screen.getByRole('button', { name: 'admin.riskControl.collapseApiKeyRows' })).toBeVisible()
    expect(screen.getByText('sk-***3')).toBeVisible()
    fireEvent.click(screen.getAllByRole('button', { name: 'admin.riskControl.deleteApiKey' })[0]!)
    expect(screen.getAllByRole('button', { name: 'admin.riskControl.undoDeleteApiKey' })).toHaveLength(1)
    fireEvent.click(screen.getAllByRole('button', { name: 'admin.riskControl.undoDeleteApiKey' })[0]!)
    expect(screen.queryByRole('button', { name: 'admin.riskControl.undoDeleteApiKey' })).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('admin.riskControl.apiKeys'), { target: { value: 'sk-input' } })
    api.testKeys.mockRejectedValueOnce(new Error('key check failed'))
    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.testInputApiKeys' }))
    await waitFor(() => expect(useAppStore.getState().toasts.at(-1)).toMatchObject({ type: 'error', message: 'key check failed' }))
    expect(screen.getByLabelText('admin.riskControl.apiKeys')).toHaveValue('sk-input')

    fireEvent.change(screen.getByPlaceholderText('admin.riskControl.auditTestPromptPlaceholder'), { target: { value: 'probe' } })
    api.testKeys.mockResolvedValueOnce({ items: [{ ...statuses[0], success_count: 5 }], audit_result: { flagged: true, highest_category: 'sexual', highest_score: 0.9, category_scores: { sexual: 0.9 }, thresholds: { sexual: 0.65 } } })
    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.testContentWithStoredApiKey' }))
    await waitFor(() => expect(api.testKeys).toHaveBeenLastCalledWith(expect.objectContaining({ api_keys: [], prompt: 'probe' })))
    expect(await screen.findByText('admin.riskControl.auditTestResult')).toBeVisible()
    expect(await screen.findByText('admin.riskControl.auditTestFlagged')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.clearApiKey' }))
    expect(screen.getByRole('button', { name: 'admin.riskControl.keepApiKey' })).toBeVisible()
    expect(screen.getByLabelText('admin.riskControl.apiKeys')).toBeDisabled()
    fireEvent.click(screen.getByTestId('risk-save-config'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ clear_api_key: true })))
  })
})

describe('RiskControlPage remaining records and audit-test branches', () => {
  beforeEach(() => {
    vi.clearAllMocks(); api.config.mockResolvedValue(config); api.status.mockResolvedValue({ process_status: 'running', queue_length: 0, queue_size: 100, processed: 0 }); api.all.mockResolvedValue([])
    api.logs.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 1 }); api.sessions.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 1 }); api.update.mockImplementation(async payload => ({ ...config, ...payload }))
    api.deleteSession.mockResolvedValue({ deleted: true }); api.clearSessions.mockResolvedValue({ deleted: 2 }); api.unban.mockResolvedValue({ status: 'active' }); api.testKeys.mockResolvedValue({ items: [], audit_result: null }); api.deleteHash.mockResolvedValue({ deleted: true }); api.clearHashes.mockResolvedValue({ deleted: 3 }); api.pause.mockResolvedValue(config)
  })
  it('renders every moderation action/result branch and applies result, group and endpoint filters', async () => {
    const base = { created_at: '2026-01-01T00:00:00Z', endpoint: '/v1/messages', provider: 'openai', model: 'm', highest_category: 'sexual', highest_score: 0.9, violation_count: 1, email_sent: false, auto_banned: false }
    const rows = [
      { ...base, id: 1, action: 'cyber_policy', flagged: false, email_sent: true, auto_banned: true },
      { ...base, id: 2, action: 'keyword_block', flagged: true, matched_keyword: 'bad', user_id: 5, user_email: 'u@example.test' },
      { ...base, id: 3, action: 'hash_block', flagged: true, user_id: null, violation_count: 0 },
      { ...base, id: 4, action: 'session_block', flagged: true, user_status: 'disabled', auto_banned: true, user_id: 6 },
      { ...base, id: 5, action: 'shadow', flagged: true },
      { ...base, id: 6, action: 'block', flagged: true, user_status: 'active' },
      { ...base, id: 7, action: 'error', error: 'moderation failed', flagged: false },
      { ...base, id: 8, action: 'other', flagged: false, error: '' },
      { ...base, id: 9, action: 'claude_safeguard', flagged: true },
      { ...base, id: 10, action: 'image_safety', flagged: false, error: 'image rejected' },
      { ...base, id: 11, action: 'openai_safety', flagged: false, error: 'invalid_prompt' },
    ]
    api.logs.mockResolvedValue({ items: rows, total: 11, page: 1, page_size: 20, pages: 1 })
    api.all.mockResolvedValue([{ id: 3, name: 'Alpha', platform: 'openai', status: 'active' }])
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'workspace.auditRecords' }))
    expect(await screen.findByText('admin.riskControl.action.cyberPolicy')).toBeInTheDocument()
    expect(screen.getByText('admin.riskControl.action.keywordBlock')).toBeInTheDocument()
    expect(screen.getByText('admin.riskControl.action.hashBlock')).toBeInTheDocument()
    expect(screen.getByText('admin.riskControl.action.sessionBlock')).toBeInTheDocument()
    expect(screen.getByText('admin.riskControl.action.shadow')).toBeInTheDocument()
    expect(screen.getByText('admin.riskControl.action.block')).toBeInTheDocument()
    expect(screen.getByText('admin.riskControl.action.error')).toBeInTheDocument()
    expect(screen.getByText('admin.riskControl.action.claudeSafeguard')).toHaveClass('bg-red-100/[0.15]')
    expect(screen.getByText('admin.riskControl.action.imageSafety')).toHaveClass('bg-pink-100/[0.15]')
    expect(screen.getByText('admin.riskControl.action.openaiSafety')).toHaveClass('bg-red-100/[0.15]')
    expect(screen.getAllByText(/admin\.riskControl\.emailSent/).length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText(/admin\.riskControl\.autoBanned/).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('admin.riskControl.violationNotCounted')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'admin.riskControl.unbanUser' }).length).toBeGreaterThanOrEqual(1)

    const filters = document.querySelector<HTMLElement>('[data-test="risk-records-filters"]')!
    const combos = within(filters).getAllByRole('combobox')
    fireEvent.click(combos[0]!)
    fireEvent.click(await screen.findByRole('option', { name: 'admin.riskControl.result.blocked' }))
    await waitFor(() => expect(api.logs).toHaveBeenLastCalledWith(expect.objectContaining({ result: 'blocked', page: 1 })))
    fireEvent.click(combos[1]!)
    fireEvent.click(await screen.findByRole('option', { name: 'Alpha (openai)' }))
    await waitFor(() => expect(api.logs).toHaveBeenLastCalledWith(expect.objectContaining({ group_id: 3, page: 1 })))
    fireEvent.click(combos[2]!)
    fireEvent.click(await screen.findByRole('option', { name: '/v1/responses' }))
    await waitFor(() => expect(api.logs).toHaveBeenLastCalledWith(expect.objectContaining({ endpoint: '/v1/responses', page: 1 })))
    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.refresh' }))
    await waitFor(() => expect(api.logs.mock.calls.length).toBeGreaterThan(4))
  })

  it('handles pasted and dropped moderation test images, removal and clearing the audit draft', async () => {
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    const inputCard = screen.getByText('admin.riskControl.auditTestInput').closest('.surface-subcard') as HTMLElement
    const image = new File(['png'], 'paste.png', { type: 'image/png' })
    fireEvent.paste(inputCard, { clipboardData: { files: [image] } })
    await waitFor(() => expect(document.querySelectorAll('img').length).toBe(1))
    const dropZone = screen.getByText('admin.riskControl.auditTestImages').closest('.rounded-lg') as HTMLElement
    const dropped = new File(['jpg'], 'drop.jpg', { type: 'image/jpeg' })
    fireEvent.drop(dropZone, { dataTransfer: { files: [dropped] } })
    await waitFor(() => expect(document.querySelectorAll('img').length).toBe(2))
    const removeButton = document.querySelectorAll('img')[0]!.parentElement!.querySelector('button')!
    fireEvent.click(removeButton)
    expect(document.querySelectorAll('img').length).toBe(1)
    fireEvent.change(screen.getByPlaceholderText('admin.riskControl.auditTestPromptPlaceholder'), { target: { value: 'draft prompt' } })
    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.clearAuditTest' }))
    expect(screen.getByPlaceholderText('admin.riskControl.auditTestPromptPlaceholder')).toHaveValue('')
    expect(document.querySelectorAll('img').length).toBe(0)
  })

  it('renders pre-block key load bars sorted by index and observe-mode worker slots', async () => {
    api.status.mockResolvedValue({
      process_status: 'running', queue_length: 0, queue_size: 100, processed: 0, mode: 'pre_block',
      pre_block_active: 2, pre_block_checked: 10, pre_block_allowed: 8, pre_block_blocked: 2, pre_block_errors: 1,
      pre_block_avg_latency_ms: 15, pre_block_api_key_active: 1, pre_block_api_key_available_count: 2,
      pre_block_api_key_total_calls: 10, active_workers: 1, worker_count: 2,
      pre_block_api_key_loads: [
        { index: 1, key_hash: 'b', masked: 'sk-***2', status: 'frozen', total: 5, success: 4, errors: 1 },
        { index: 0, key_hash: 'a', masked: 'sk-***1', status: 'ok', total: 10, success: 10, errors: 0 },
      ],
    })
    const first = renderWithQuery(<RiskControlPage />)
    await waitFor(() => expect(document.querySelector('[data-test="pre-block-runtime-cards"]')).not.toBeNull())
    const loadCard = document.querySelector<HTMLElement>('[data-test="pre-block-runtime-cards"]')!
    const rows = Array.from(loadCard.querySelectorAll('[data-test="pre-block-api-key-load-list"] > div'))
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('#1')
    expect(rows[0]).toHaveTextContent('sk-***1')
    expect(rows[1]).toHaveTextContent('#2')
    const widths = Array.from(loadCard.querySelectorAll<HTMLElement>('[style*="width:"]')).map(element => element.style.width)
    expect(widths).toEqual(expect.arrayContaining(['100%', '50%']))
    first.unmount()

    api.status.mockResolvedValue({ process_status: 'running', queue_length: 0, queue_size: 100, processed: 0, mode: 'observe', risk_control_enabled: true, enabled: true, worker_count: 3, active_workers: 1 })
    const second = renderWithQuery(<RiskControlPage />)
    await waitFor(() => expect(screen.getAllByTitle('admin.riskControl.workerActive').length).toBe(1))
    expect(screen.getAllByTitle('admin.riskControl.workerIdle').length).toBe(2)
    second.unmount()

    api.status.mockResolvedValue({ process_status: 'running', queue_length: 0, queue_size: 100, processed: 0, mode: 'observe', risk_control_enabled: false, enabled: true, worker_count: 1, active_workers: 0 })
    renderWithQuery(<RiskControlPage />)
    expect(await screen.findByTitle('admin.riskControl.workerDisabled')).toBeInTheDocument()
  })

  it('resets threshold edits, changes page sizes and sorts multi-category moderation scores', async () => {
    api.logs.mockResolvedValue({ items: [{ id: 1, created_at: '2026-01-01T00:00:00Z', action: 'block', flagged: true, user_id: 1 }], total: 45, page: 1, page_size: 20, pages: 3 })
    api.sessions.mockResolvedValue({ items: [{ id: 1, block_key: 'session-key', session_id: 'session-1', created_at: '2026-01-01T00:00:00Z', expires_at: '2027-01-01T00:00:00Z' }], total: 45, page: 1, page_size: 20, pages: 3 })
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'workspace.auditRecords' }))
    await waitFor(() => expect(document.querySelector('[data-test="risk-records"]')).not.toBeNull())
    const records = document.querySelector<HTMLElement>('[data-test="risk-records"]')!
    await waitFor(() => expect(within(records.querySelector('.pagination-pages') as HTMLElement).getByText('2')).toBeInTheDocument())
    fireEvent.click(within(records).getByRole('combobox', { name: 'pagination.perPage' }))
    fireEvent.click(await screen.findByRole('option', { name: '50' }))
    await waitFor(() => expect(api.logs).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, page_size: 50 })))

    fireEvent.click(screen.getByText('admin.riskControl.openSettings'))
    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.riskThresholds' }))
    const threshold = document.querySelector<HTMLInputElement>('[data-test="risk-threshold-sexual"]')!
    const original = threshold.value
    fireEvent.change(threshold, { target: { value: '72' } })
    expect(threshold).toHaveValue(72)
    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.riskThresholdReset' }))
    expect(threshold).toHaveValue(Number(original))

    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.sessionBlocks' }))
    const settingsDialog = screen.getByRole('dialog')
    await waitFor(() => expect(within(settingsDialog).getByRole('combobox', { name: 'pagination.perPage' })).toBeInTheDocument())
    fireEvent.click(within(settingsDialog).getByRole('combobox', { name: 'pagination.perPage' }))
    fireEvent.click(await screen.findByRole('option', { name: '50' }))
    await waitFor(() => expect(api.sessions).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, page_size: 50 })))

    api.testKeys.mockResolvedValueOnce({
      items: [{ index: 0, key_hash: 'h1', masked: 'sk-***1', status: 'ok', failure_count: 0, success_count: 1, configured: false }],
      audit_result: { flagged: true, highest_category: 'sexual', highest_score: 0.9, category_scores: { sexual: 0.9, violence: 0.2 }, thresholds: { sexual: 0.65, violence: 0.5 } },
    })
    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.basic' }))
    fireEvent.change(screen.getByLabelText('admin.riskControl.apiKeys'), { target: { value: 'sk-input' } })
    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.testInputApiKeys' }))
    expect(await screen.findByText('admin.riskControl.auditTestResult')).toBeInTheDocument()
    const scoreSection = screen.getByText('admin.riskControl.auditTestResult').closest('.surface-subcard') as HTMLElement
    expect(scoreSection).toHaveTextContent('sexual')
    expect(scoreSection).toHaveTextContent('violence')
    expect(within(scoreSection).getAllByText('admin.riskControl.auditTestFlagged').length).toBeGreaterThanOrEqual(1)
  })

  // Boundary: pre-block synchronous counters and extraction metrics stay separate from worker queue.
  it('shows pre-block synchronous moderation metrics separately from worker queue', async () => {
    api.status.mockResolvedValue({
      ...config, process_status: 'running', queue_length: 0, queue_size: 100, processed: 0, mode: 'pre_block',
      pre_block_active: 2, pre_block_checked: 128, pre_block_allowed: 120, pre_block_blocked: 8, pre_block_errors: 1,
      pre_block_avg_latency_ms: 86, extraction_attempted: 129, extraction_succeeded: 128, extraction_empty: 0, extraction_failed: 1,
      pre_block_api_key_active: 2, pre_block_api_key_available_count: 2, pre_block_api_key_total_calls: 128,
      active_workers: 3, worker_count: 7, pre_block_api_key_loads: [],
    })
    renderWithQuery(<RiskControlPage />)
    await screen.findByText('admin.riskControl.preBlockSyncStatus')
    expect(screen.getByText('admin.riskControl.preBlockSyncHint')).toBeVisible()
    expect(screen.queryByText('admin.riskControl.workerStatus')).not.toBeInTheDocument()
    const grid = document.querySelector('[data-test="pre-block-metric-grid"]') as HTMLElement
    expect(grid.textContent).toContain('128')
    expect(grid.textContent).toContain('120')
    expect(grid.textContent).toContain('8')
    expect(grid.textContent).toContain('86 ms')
    expect(document.querySelector('[data-test="pre-block-api-key-load-card"]')?.textContent).toContain('admin.riskControl.preBlockAPIKeyLoadSummary')
    expect(document.querySelector('[data-test="content-extraction-runtime"]')?.textContent).toContain('admin.riskControl.extractionStatus')
    expect(document.querySelector('[data-test="content-extraction-metric-attempted"]')?.textContent).toContain('129')
    expect(document.querySelector('[data-test="content-extraction-metric-succeeded"]')?.textContent).toContain('128')
    expect(document.querySelector('[data-test="content-extraction-metric-failed"]')?.textContent).toContain('1')
  })

  // Success/boundary: effective policy matrix and migrated endpoint pool render the complete contract.
  it('shows the effective policy matrix and the migrated endpoint pool', async () => {
    const endpoint = {
      id: 'default', name: 'OpenAI Moderation', enabled: true, priority: 1, base_url: 'https://moderation.example.test/v1',
      model: 'omni-moderation-latest', proxy_id: null, timeout_ms: 3000, cooldown_seconds: 30, failure_threshold: 3,
      api_key_configured: true, api_key_count: 1, api_keys: [], api_keys_text: '', persisted: true,
      runtime: { status: 'healthy', failure_count: 0, last_error: '', half_open: false },
    }
    api.config.mockResolvedValue({ ...config, endpoints: [endpoint] })
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    const pool = document.querySelector('[data-test="moderation-endpoint-pool"]') as HTMLElement
    expect(pool.textContent).toContain('admin.riskControl.endpointPool.title')
    expect(document.querySelector('[data-test="moderation-effective-behavior"]')?.textContent).toContain('admin.riskControl.policyHelp.combinations.pre_block.blocking')
    fireEvent.click(screen.getByRole('button', { name: 'admin.riskControl.policyHelp.open' }))
    expect(await screen.findByText('admin.riskControl.policyHelp.combinations.observe.blocking')).toBeVisible()
    expect(screen.getByText('admin.riskControl.policyHelp.combinations.off.any')).toBeVisible()
  })

  // Trust boundary: malformed keywords, thresholds and model filters normalize before saving.
  it('normalizes audit filters, keywords, and thresholds at trust boundaries', async () => {
    api.config.mockResolvedValue({
      ...config,
      thresholds: { sexual: 1.2, harassment: Number.NaN },
      blocked_keywords: [' One ', 'two', 'one'],
      keyword_blocking_mode: 'unknown',
      model_filter: null,
    })
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.keywords' }))
    const keywords = screen.getByPlaceholderText('admin.riskControl.blockedKeywordsPlaceholder')
    fireEvent.change(keywords, { target: { value: ' One\ntwo\none\n\n' } })
    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.riskThresholds' }))
    const sexual = document.querySelector<HTMLInputElement>('[data-test="risk-threshold-sexual"]')!
    expect(sexual).toHaveValue(100)
    fireEvent.change(sexual, { target: { value: '150' } })
    fireEvent.click(screen.getByTestId('risk-save-config'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({
      thresholds: expect.objectContaining({ sexual: 1 }),
      blocked_keywords: ['One', 'two'],
      keyword_blocking_mode: 'keyword_and_api',
      model_filter: { type: 'all', models: [] },
    })))
  })

  // Generation isolation: an older runtime response cannot overwrite the newest status or loading state.
  it('ignores an older runtime response and its loading state after a newer refresh settles', async () => {
    const intervals: Array<{ cb: () => void; ms: number }> = []
    const setIntervalSpy = vi.spyOn(window, 'setInterval').mockImplementation(((cb: TimerHandler, ms?: number) => {
      intervals.push({ cb: cb as () => void, ms: ms ?? 0 })
      return 4321
    }) as unknown as typeof window.setInterval)
    const clearIntervalSpy = vi.spyOn(window, 'clearInterval').mockImplementation((() => {}) as unknown as typeof window.clearInterval)
    renderWithQuery(<RiskControlPage />)
    await screen.findByText('admin.riskControl.preBlockSyncStatus')
    let resolveOld!: (value: unknown) => void
    api.status.mockReset()
    api.status.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve })).mockResolvedValueOnce({ ...config, process_status: 'running', queue_length: 0, queue_size: 100, processed: 12, mode: 'pre_block', pre_block_active: 2, pre_block_checked: 10, pre_block_allowed: 8, pre_block_blocked: 2, pre_block_errors: 1, pre_block_avg_latency_ms: 15 })
    const timer = intervals.filter(interval => interval.ms === 15000).at(-1)!
    await act(async () => {
      timer.cb()
      timer.cb()
      await Promise.resolve()
    })
    await waitFor(() => expect(screen.getByText('admin.riskControl.processed').nextElementSibling).toHaveTextContent('12'))
    expect(screen.getByRole('button', { name: 'admin.riskControl.refreshStatus' })).toBeEnabled()
    await act(async () => {
      resolveOld?.({ ...config, process_status: 'running', queue_length: 0, queue_size: 100, processed: 1, mode: 'pre_block', pre_block_active: 2, pre_block_checked: 10, pre_block_allowed: 8, pre_block_blocked: 2, pre_block_errors: 1, pre_block_avg_latency_ms: 15 })
      await Promise.resolve()
    })
    expect(screen.getByText('admin.riskControl.processed').nextElementSibling).toHaveTextContent('12')
    expect(screen.getByRole('button', { name: 'admin.riskControl.refreshStatus' })).toBeEnabled()
    setIntervalSpy.mockRestore()
    clearIntervalSpy.mockRestore()
  })

  // Failure/attribution: logs show the moderation platform and endpoint health warnings stay amber.
  it('shows moderation platform attribution and warning endpoint health', async () => {
    const endpoint = {
      id: 'default', name: 'OpenAI Moderation', enabled: true, priority: 1, base_url: 'https://moderation.example.test/v1',
      model: 'omni-moderation-latest', proxy_id: null, timeout_ms: 3000, cooldown_seconds: 30, failure_threshold: 3,
      api_key_configured: true, api_key_count: 1, api_keys: [], api_keys_text: '', persisted: true,
      runtime: { status: 'degraded', failure_count: 1, last_error: 'http_500', half_open: false },
    }
    api.config.mockResolvedValue({ ...config, endpoints: [endpoint] })
    api.status.mockResolvedValue({ ...config, process_status: 'running', queue_length: 0, queue_size: 100, processed: 0, mode: 'pre_block', endpoints: [endpoint] })
    api.logs.mockResolvedValue({
      items: [{
        id: 1, request_id: 'req-1', user_id: 7, user_email: 'user@example.test', api_key_id: 9, api_key_name: 'Key',
        group_id: 3, group_name: 'Default', moderation_endpoint_id: 'default', moderation_endpoint_name: 'OpenAI Moderation',
        endpoint: '/v1/responses', provider: 'openai', model: 'gpt-5', mode: 'pre_block', action: 'allow', flagged: false,
        highest_category: 'harassment', highest_score: 0.1, matched_keyword: '', category_scores: {}, threshold_snapshot: {},
        input_excerpt: 'hello', input_content: 'hello full scan window', input_content_truncated: false, upstream_latency_ms: 12,
        error: '', violation_count: 0, auto_banned: false, email_sent: false, user_status: 'active', queue_delay_ms: null,
        created_at: '2026-08-30T00:00:00Z',
      }],
      total: 1, page: 1, page_size: 20, pages: 1,
    })
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'workspace.auditRecords' }))
    expect(await screen.findByText('OpenAI Moderation')).toBeVisible()
    fireEvent.click(screen.getByText('admin.riskControl.openSettings'))
    const pool = document.querySelector('[data-test="moderation-endpoint-pool"]') as HTMLElement
    expect(pool.textContent).toContain('admin.riskControl.endpointPool.status.degraded')
    expect(pool.querySelector('[class~="bg-amber-50/[0.15]"]')).not.toBeNull()
  })
})

describe('RiskControlPage upstream rejection detail', () => {
  // Provider refusals retain both the prompt and upstream explanation. Image
  // refusal evidence is pink/log-only; text safety violations remain red.
  it.each([
    ['claude_safeguard', 'claudeSafeguard', 'red'],
    ['openai_safety', 'openaiSafety', 'red'],
    ['image_safety', 'imageSafety', 'pink'],
  ])('renders %s refusal evidence without classifying it as an audit error', async (action, label, color) => {
    api.logs.mockResolvedValue({ items: [{ id: 21, created_at: '2026-01-01T00:00:00Z', endpoint: '/v1/responses', provider: 'openai', model: 'm', action, flagged: true, highest_category: action, highest_score: 1, violation_count: 0, email_sent: false, auto_banned: false, input_excerpt: 'stored prompt', error: 'upstream_status=400 safety refusal' }], total: 1, page: 1, page_size: 20, pages: 1 })
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'workspace.auditRecords' }))
    const badge = await screen.findByText('admin.riskControl.action.' + label)
    expect(badge).toHaveClass(`bg-${color}-100/[0.15]`)
    expect(badge).not.toHaveClass('bg-amber-100/[0.15]')
    fireEvent.click(screen.getByTitle('stored prompt'))
    const dialog = await screen.findByRole('dialog', { name: 'admin.riskControl.inputDetailTitle' })
    expect(within(dialog).getByText('stored prompt')).toBeVisible()
    expect(dialog.querySelector('[data-test="input-detail-upstream-error"]')).toHaveTextContent('upstream_status=400 safety refusal')
    expect(api.update).not.toHaveBeenCalled()
  })

  it('shows the upstream rejection below the stored audit excerpt', async () => {
    const row = { id: 21, created_at: '2026-01-01T00:00:00Z', endpoint: '/v1/responses', provider: 'openai', model: 'gpt-5', action: 'openai_safety', flagged: false, highest_category: 'openai_safety:invalid_prompt', highest_score: 1, matched_keyword: '', violation_count: 0, email_sent: false, auto_banned: false, input_excerpt: 'flagged reasoning prompt', error: 'upstream_status=400 code=invalid_prompt' }
    api.logs.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 20, pages: 1 })
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'workspace.auditRecords' }))
    fireEvent.click(await screen.findByTitle('flagged reasoning prompt'))
    const dialog = await screen.findByRole('dialog', { name: 'admin.riskControl.inputDetailTitle' })
    expect(within(dialog).getByText('flagged reasoning prompt')).toBeVisible()
    expect(within(dialog).getByText('admin.riskControl.inputDetailUpstreamError')).toBeVisible()
    const block = dialog.querySelector('[data-test="input-detail-upstream-error"]') as HTMLElement
    expect(block.textContent).toContain('upstream_status=400 code=invalid_prompt')
  })
})
