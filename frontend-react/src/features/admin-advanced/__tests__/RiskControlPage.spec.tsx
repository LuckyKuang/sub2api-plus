import en from '@/i18n/locales/en'
import zh from '@/i18n/locales/zh'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import RiskControlPage from '../RiskControlPage'
import { renderWithQuery } from '../testUtils'

const api = vi.hoisted(() => ({ config: vi.fn(), update: vi.fn(), status: vi.fn(), logs: vi.fn(), unban: vi.fn(), pause: vi.fn(), clearHashes: vi.fn(), clearSessions: vi.fn(), testKeys: vi.fn(), all: vi.fn() }))
vi.mock('../api', async importOriginal => ({ ...(await importOriginal<typeof import('../api')>()), riskAPI: api, groupsAPI: { all: api.all } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const config = { enabled: true, mode: 'pre_block', text_api_mode: 'blocking', base_url: 'https://example.test', model: 'moderation', endpoints: [], timeout_ms: 3000, sample_rate: 100, all_groups: true, group_ids: [], thresholds: { sexual: 0.65, harassment: 0.98 }, blocked_keywords: [], keyword_blocking_mode: 'keyword_and_api', model_filter: { type: 'all', models: [] }, worker_count: 4, queue_size: 100, block_status: 403, block_message: 'blocked', email_on_hit: false, auto_ban_enabled: false, ban_threshold: 10, violation_window_hours: 1, retry_count: 0, hit_retention_days: 1, non_hit_retention_days: 1, session_block_enabled: false, session_block_ttl_seconds: 60 }

describe('RiskControlPage requirements', () => {
  beforeEach(() => {
    vi.clearAllMocks(); api.config.mockResolvedValue(config); api.status.mockResolvedValue({ process_status: 'running', queue_length: 0, queue_size: 100, processed: 0 }); api.all.mockResolvedValue([])
    api.logs.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 1 }); api.update.mockImplementation(async payload => ({ ...config, ...payload }))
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
    const search = await screen.findByLabelText('admin.riskControl.search')
    fireEvent.change(search, { target: { value: 'request-42' } })
    fireEvent.click(screen.getByRole('tab', { name: 'workspace.riskControl' }))
    fireEvent.click(screen.getByRole('tab', { name: 'workspace.auditRecords' }))
    expect(screen.getByLabelText('admin.riskControl.search')).toHaveValue('request-42')
    expect(api.update).not.toHaveBeenCalled()
  })
  // Success/boundary: percentages convert to fractions and include/exclude model scope is preserved.
  it('saves model include scope and edited thresholds', async () => {
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.scope' }))
    fireEvent.click(screen.getByLabelText('admin.riskControl.modelFilterInclude'))
    fireEvent.change(screen.getByLabelText('admin.riskControl.modelFilterModels'), { target: { value: 'gpt-5.5, gpt-5.4' } })
    fireEvent.click(screen.getByRole('tab', { name: 'admin.riskControl.tabs.riskThresholds' }))
    fireEvent.change(screen.getByTestId('risk-threshold-sexual'), { target: { value: '72' } })
    fireEvent.click(screen.getByTestId('risk-save-config'))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ model_filter: { type: 'include', models: ['gpt-5.5', 'gpt-5.4'] }, thresholds: expect.objectContaining({ sexual: 0.72 }) })))
  })
  // Success/side effect: input-key testing is independent of saving the key pool.
  it('tests input keys without saving configuration', async () => {
    api.testKeys.mockResolvedValue({ items: [] })
    renderWithQuery(<RiskControlPage />)
    fireEvent.click(await screen.findByText('admin.riskControl.openSettings'))
    fireEvent.change(screen.getByLabelText('admin.riskControl.apiKeys'), { target: { value: 'sk-input' } })
    fireEvent.click(screen.getByText('common.test · admin.riskControl.inputApiKeyCount'))
    await waitFor(() => expect(api.testKeys).toHaveBeenCalledWith({ api_keys: ['sk-input'] }))
    expect(api.update).not.toHaveBeenCalled()
  })
  // Success: individual key deletion is hash-based and independent of replacement input.
  it('deletes a selected stored key by hash without replacing remaining keys', async () => {
    api.config.mockResolvedValue({ ...config, api_key_count: 2, api_key_statuses: [{ index: 0, key_hash: 'hash-1', masked: 'sk-***1', status: 'active', failure_count: 0, success_count: 1 }] })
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
})
