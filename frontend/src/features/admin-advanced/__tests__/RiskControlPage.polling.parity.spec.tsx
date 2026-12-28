import { act } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import RiskControlPage from '../RiskControlPage'
import { renderWithQuery } from '../testUtils'

const api = vi.hoisted(() => ({ config: vi.fn(), update: vi.fn(), status: vi.fn(), logs: vi.fn(), unban: vi.fn(), pause: vi.fn(), clearHashes: vi.fn(), deleteHash: vi.fn(), clearSessions: vi.fn(), deleteSession: vi.fn(), testKeys: vi.fn(), all: vi.fn(), sessions: vi.fn(), proxies: vi.fn() }))
const riskAPI = vi.hoisted(() => ({
  getConfig: api.config, updateConfig: api.update, getStatus: api.status, listLogs: api.logs,
  unbanUser: api.unban, setEndpointPaused: api.pause, clearFlaggedHashes: api.clearHashes,
  deleteFlaggedHash: api.deleteHash, clearSessionBlocks: api.clearSessions, deleteSessionBlock: api.deleteSession,
  testAPIKeys: api.testKeys, listSessionBlocks: api.sessions,
}))
vi.mock('@/api/admin', () => ({ adminAPI: {
  riskControl: riskAPI,
  groups: { getAll: api.all },
  proxies: { getAll: api.proxies },
} }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'en' }, t: (key: string) => key }) }))

const config = { enabled: true, mode: 'pre_block', text_api_mode: 'blocking', base_url: 'https://example.test', model: 'moderation', endpoints: [], timeout_ms: 3000, sample_rate: 100, all_groups: true, group_ids: [], thresholds: { sexual: 0.65, harassment: 0.98 }, blocked_keywords: [], keyword_blocking_mode: 'keyword_and_api', model_filter: { type: 'all', models: [] }, worker_count: 4, queue_size: 100, block_status: 403, block_message: 'blocked', email_on_hit: false, auto_ban_enabled: false, ban_threshold: 10, violation_window_hours: 1, retry_count: 0, hit_retention_days: 1, non_hit_retention_days: 1, session_block_enabled: false, session_block_ttl_seconds: 60 }

beforeEach(() => {
  vi.clearAllMocks()
  api.config.mockResolvedValue(config)
  api.status.mockResolvedValue({ process_status: 'running', queue_length: 0, queue_size: 100, processed: 0 })
  api.all.mockResolvedValue([])
  api.proxies.mockResolvedValue([])
  api.logs.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 1 })
  api.sessions.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20, pages: 1 })
})

describe('admin RiskControlView', () => {
  it('polls runtime status every 15 seconds and stops polling after unmount', async () => {
    vi.useFakeTimers()
    try {
      const view = renderWithQuery(<RiskControlPage />)
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      api.status.mockClear()
      await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
      expect(api.status).toHaveBeenCalledTimes(1)
      view.unmount()
      await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
      expect(api.status).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
