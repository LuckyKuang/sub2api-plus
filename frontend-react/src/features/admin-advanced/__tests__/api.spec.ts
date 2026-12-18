import { beforeEach, describe, expect, it, vi } from 'vitest'

const client = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }))
vi.mock('@/api/client', () => ({ apiClient: client }))

import {
  announcementsAPI,
  emptyPromptFilters,
  groupsAPI,
  pluginsAPI,
  promptAPI,
  promptQuery,
  riskAPI,
  settingsAPI,
  systemAPI,
} from '../api'

const ok = (data: unknown) => Promise.resolve({ data })

beforeEach(() => {
  vi.clearAllMocks()
})

describe('admin-advanced API contracts', () => {
  it('covers plugin upload/enable/disable/config/test/status/ui-session endpoints', async () => {
    client.get.mockImplementation(() => ok({ ok: true }))
    client.post.mockImplementation(() => ok({ ok: true }))
    client.put.mockImplementation(() => ok({ ok: true }))
    client.delete.mockImplementation(() => ok({ ok: true }))
    await pluginsAPI.list()
    expect(client.get).toHaveBeenLastCalledWith('/admin/plugins')
    const file = new File(['zip'], 'plugin.zip', { type: 'application/zip' })
    await pluginsAPI.upload(file)
    expect(client.post).toHaveBeenLastCalledWith('/admin/plugins/upload', expect.any(FormData), { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 })
    const form = client.post.mock.calls[0]![1] as FormData
    expect(form.get('plugin')).toBe(file)
    await pluginsAPI.enable(7, 80, true)
    expect(client.post).toHaveBeenLastCalledWith('/admin/plugins/7/enable', { rollout_percent: 80, accept_untested: true })
    await pluginsAPI.disable(7)
    expect(client.post).toHaveBeenLastCalledWith('/admin/plugins/7/disable')
    await pluginsAPI.remove(7)
    expect(client.delete).toHaveBeenLastCalledWith('/admin/plugins/7')
    await pluginsAPI.getConfig(7)
    expect(client.get).toHaveBeenLastCalledWith('/admin/plugins/7/config')
    await pluginsAPI.saveConfig(7, { enabled: true })
    expect(client.put).toHaveBeenLastCalledWith('/admin/plugins/7/config', { enabled: true })
    await pluginsAPI.test(7)
    expect(client.post).toHaveBeenLastCalledWith('/admin/plugins/7/test')
    await pluginsAPI.status(7)
    expect(client.get).toHaveBeenLastCalledWith('/admin/plugins/7/status')
    await pluginsAPI.createUISession(7)
    expect(client.post).toHaveBeenLastCalledWith('/admin/plugins/7/ui-session')
  })

  it('lists active and all groups with the right include flag', async () => {
    client.get.mockImplementation(() => ok([{ id: 1, name: 'g' }]))
    await expect(groupsAPI.all()).resolves.toEqual([{ id: 1, name: 'g' }])
    expect(client.get).toHaveBeenLastCalledWith('/admin/groups/all', { params: { include_inactive: true } })
    await groupsAPI.getAll()
    expect(client.get).toHaveBeenLastCalledWith('/admin/groups/all')
  })

  it('forwards announcement filters, signal and CRUD payloads', async () => {
    const signal = new AbortController().signal
    client.get.mockImplementation(() => ok({ items: [] }))
    client.post.mockImplementation(() => ok({ id: 1 }))
    client.put.mockImplementation(() => ok({ id: 1 }))
    client.delete.mockImplementation(() => ok({}))
    await announcementsAPI.list(2, 10, { status: 'active' }, signal)
    expect(client.get).toHaveBeenLastCalledWith('/admin/announcements', { params: { page: 2, page_size: 10, status: 'active' }, signal })
    await announcementsAPI.create({ title: 'x' })
    expect(client.post).toHaveBeenLastCalledWith('/admin/announcements', { title: 'x' })
    await announcementsAPI.update(4, { title: 'y' })
    expect(client.put).toHaveBeenLastCalledWith('/admin/announcements/4', { title: 'y' })
    await announcementsAPI.delete(4)
    expect(client.delete).toHaveBeenLastCalledWith('/admin/announcements/4')
    await announcementsAPI.readStatus(4, 1, 20, { q: 'u' }, signal)
    expect(client.get).toHaveBeenLastCalledWith('/admin/announcements/4/read-status', { params: { page: 1, page_size: 20, q: 'u' }, signal })
  })

  it('covers risk API endpoints including encoded pause and resume', async () => {
    client.get.mockImplementation(() => ok({}))
    client.post.mockImplementation(() => ok({}))
    client.put.mockImplementation(() => ok({}))
    client.delete.mockImplementation(() => ok({}))
    await riskAPI.config()
    expect(client.get).toHaveBeenLastCalledWith('/admin/risk-control/config')
    await riskAPI.update({ enabled: true })
    expect(client.put).toHaveBeenLastCalledWith('/admin/risk-control/config', { enabled: true })
    await riskAPI.status()
    expect(client.get).toHaveBeenLastCalledWith('/admin/risk-control/status')
    await riskAPI.logs({ page: 1 })
    expect(client.get).toHaveBeenLastCalledWith('/admin/risk-control/logs', { params: { page: 1 } })
    await riskAPI.unban(9)
    expect(client.post).toHaveBeenLastCalledWith('/admin/risk-control/users/9/unban')
    await riskAPI.pause('ep/a b', true)
    expect(client.post).toHaveBeenLastCalledWith('/admin/risk-control/endpoints/ep%2Fa%20b/pause')
    await riskAPI.pause('ep', false)
    expect(client.post).toHaveBeenLastCalledWith('/admin/risk-control/endpoints/ep/resume')
    await riskAPI.clearHashes()
    expect(client.delete).toHaveBeenLastCalledWith('/admin/risk-control/hashes/all')
    await riskAPI.clearSessions()
    expect(client.delete).toHaveBeenLastCalledWith('/admin/risk-control/sessions/all')
    await riskAPI.testKeys({ keys: [] })
    expect(client.post).toHaveBeenLastCalledWith('/admin/risk-control/api-keys/test', { keys: [] })
  })

  it('normalizes prompt filters into query params without invalid numbers or dates', () => {
    expect(promptQuery(emptyPromptFilters())).toEqual({})
    expect(promptQuery({
      ...emptyPromptFilters(),
      decision: ' block ', risk_level: 'high', endpoint: 'chat', request_id: 'r1', client_ip: '1.2.3.4', prompt_hash: 'h', keyword: ' k ',
      group_id: '7', user_id: '0', api_key_id: '3.5', start_at: '2026-01-02T03:04:05Z', end_at: 'not-a-date',
    })).toEqual({
      decision: 'block', risk_level: 'high', endpoint: 'chat', request_id: 'r1', client_ip: '1.2.3.4', prompt_hash: 'h', keyword: 'k', group_id: 7,
      start_at: '2026-01-02T03:04:05.000Z',
    })
  })

  it('covers prompt audit API endpoints and delete confirmation payload', async () => {
    client.get.mockImplementation(() => ok({}))
    client.post.mockImplementation(() => ok({}))
    client.put.mockImplementation(() => ok({}))
    client.delete.mockImplementation(() => ok({}))
    await promptAPI.config()
    expect(client.get).toHaveBeenLastCalledWith('/admin/prompt-audit/config')
    await promptAPI.update({ enabled: true })
    expect(client.put).toHaveBeenLastCalledWith('/admin/prompt-audit/config', { enabled: true })
    await promptAPI.probe({ id: 'e1' } as never)
    expect(client.post).toHaveBeenLastCalledWith('/admin/prompt-audit/endpoints/probe', { endpoint: { id: 'e1' } })
    await promptAPI.runtime()
    expect(client.get).toHaveBeenLastCalledWith('/admin/prompt-audit/runtime')
    const filters = { ...emptyPromptFilters(), keyword: 'secret', group_id: '2' }
    await promptAPI.events(filters, 2, 25)
    expect(client.get).toHaveBeenLastCalledWith('/admin/prompt-audit/events', { params: { page: 2, page_size: 25, keyword: 'secret', group_id: 2 } })
    await promptAPI.event(5)
    expect(client.get).toHaveBeenLastCalledWith('/admin/prompt-audit/events/5')
    await promptAPI.delete(5)
    expect(client.delete).toHaveBeenLastCalledWith('/admin/prompt-audit/events/5')
    await promptAPI.batchDelete([1, 2])
    expect(client.post).toHaveBeenLastCalledWith('/admin/prompt-audit/events/batch-delete', { ids: [1, 2] })
    await promptAPI.previewDelete(filters)
    expect(client.post).toHaveBeenLastCalledWith('/admin/prompt-audit/events/delete-preview', { keyword: 'secret', group_id: 2 })
    const preview = { matched_count: 1, snapshot_max_id: 9, filter_hash: 'fh', confirmation_token: 'tok', expires_at: '' }
    await promptAPI.deleteByFilter(filters, preview)
    expect(client.post).toHaveBeenLastCalledWith('/admin/prompt-audit/events/delete-by-filter', {
      filter: { keyword: 'secret', group_id: 2 }, snapshot_max_id: 9, filter_hash: 'fh', confirmation_token: 'tok', confirm: true,
    })
  })

  it('covers system version/update/rollback/restart and settings endpoints', async () => {
    client.get.mockImplementation(() => ok({}))
    client.post.mockImplementation(() => ok({}))
    client.put.mockImplementation(() => ok({}))
    await systemAPI.version()
    expect(client.get).toHaveBeenLastCalledWith('/admin/system/version')
    await systemAPI.checkUpdates()
    expect(client.get).toHaveBeenLastCalledWith('/admin/system/check-updates', { params: undefined })
    await systemAPI.checkUpdates(true)
    expect(client.get).toHaveBeenLastCalledWith('/admin/system/check-updates', { params: { force: 'true' } })
    await systemAPI.rollbackVersions()
    expect(client.get).toHaveBeenLastCalledWith('/admin/system/rollback-versions')
    await systemAPI.update()
    expect(client.post).toHaveBeenLastCalledWith('/admin/system/update', undefined, { timeout: 900000 })
    await systemAPI.rollback('1.2.3')
    expect(client.post).toHaveBeenLastCalledWith('/admin/system/rollback', { version: '1.2.3' }, { timeout: 900000 })
    await systemAPI.restart()
    expect(client.post).toHaveBeenLastCalledWith('/admin/system/restart')
    await settingsAPI.get()
    expect(client.get).toHaveBeenLastCalledWith('/admin/settings')
    await settingsAPI.update({ site_name: 'S' })
    expect(client.put).toHaveBeenLastCalledWith('/admin/settings', { site_name: 'S' })
    await settingsAPI.testSmtp({ host: 'h' })
    expect(client.post).toHaveBeenLastCalledWith('/admin/settings/test-smtp', { host: 'h' })
    await settingsAPI.sendTestEmail({ to: 'a@b.c' })
    expect(client.post).toHaveBeenLastCalledWith('/admin/settings/send-test-email', { to: 'a@b.c' })
  })
})
