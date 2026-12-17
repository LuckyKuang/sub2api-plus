import { beforeEach, describe, expect, it, vi } from 'vitest'

const { get, post, put, remove } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), remove: vi.fn() }))
vi.mock('@/api/client', () => ({ apiClient: { get, post, put, delete: remove } }))

import * as antigravity from '@/api/admin/antigravity'
import * as gemini from '@/api/admin/gemini'
import * as cnProviders from '@/api/admin/cnProviders'
import * as plugins from '@/api/admin/plugins'
import * as quality from '@/api/admin/qualityInspection'
import * as imageTasks from '@/api/imageTasks'

describe('admin provider and image-task API contracts', () => {
  beforeEach(() => {
    for (const mock of [get, post, put, remove]) mock.mockReset().mockResolvedValue({ data: {} })
  })

  it('posts OAuth credentials unchanged and includes a proxy only when selected', async () => {
    const auth = { auth_url: 'https://auth.test', session_id: 's', state: 'state' }
    post.mockResolvedValue({ data: auth })
    await expect(antigravity.generateAuthUrl({ proxy_id: 2 })).resolves.toEqual(auth)
    expect(post).toHaveBeenLastCalledWith('/admin/antigravity/oauth/auth-url', { proxy_id: 2 })
    await antigravity.exchangeCode({ session_id: 's', state: 'state', code: 'c' })
    expect(post).toHaveBeenLastCalledWith('/admin/antigravity/oauth/exchange-code', { session_id: 's', state: 'state', code: 'c' })
    await antigravity.refreshAntigravityToken('refresh')
    expect(post).toHaveBeenLastCalledWith('/admin/antigravity/oauth/refresh-token', { refresh_token: 'refresh' })
    await antigravity.refreshAntigravityToken('refresh', 3)
    expect(post).toHaveBeenLastCalledWith('/admin/antigravity/oauth/refresh-token', { refresh_token: 'refresh', proxy_id: 3 })
    await gemini.generateAuthUrl({ oauth_type: 'ai_studio', project_id: 'p' })
    expect(post).toHaveBeenLastCalledWith('/admin/gemini/oauth/auth-url', { oauth_type: 'ai_studio', project_id: 'p' })
    await gemini.exchangeCode({ session_id: 's', state: 'state', code: 'c' })
    expect(post).toHaveBeenLastCalledWith('/admin/gemini/oauth/exchange-code', { session_id: 's', state: 'state', code: 'c' })
    await gemini.getCapabilities()
    expect(get).toHaveBeenLastCalledWith('/admin/gemini/oauth/capabilities')
  })

  it('uses account-scoped CN quota and balance endpoints', async () => {
    const quota = { provider: 'kimi', success: true, fetched_at: 1, persisted: true }
    const balance = { provider: 'deepseek', success: true, balance: 2, available: true, fetched_at: 1, persisted: true }
    get.mockResolvedValueOnce({ data: quota }).mockResolvedValueOnce({ data: balance })
    await expect(cnProviders.queryQuota(4)).resolves.toEqual(quota)
    await expect(cnProviders.queryBalance(5)).resolves.toEqual(balance)
    expect(get).toHaveBeenNthCalledWith(1, '/admin/cn-providers/accounts/4/quota')
    expect(get).toHaveBeenNthCalledWith(2, '/admin/cn-providers/accounts/5/balance')
  })

  it('preserves plugin lifecycle payloads and multipart upload settings', async () => {
    const installation = { id: 1 }
    get.mockResolvedValue({ data: installation })
    post.mockResolvedValue({ data: installation })
    put.mockResolvedValue({ data: { enabled: true } })
    await plugins.list()
    await plugins.enable(1, 25, true)
    await plugins.disable(1)
    await plugins.test(1)
    await plugins.status(1)
    await plugins.createUISession(1)
    expect(post).toHaveBeenCalledWith('/admin/plugins/1/enable', { rollout_percent: 25, accept_untested: true })
    expect(post).toHaveBeenCalledWith('/admin/plugins/1/disable')
    expect(post).toHaveBeenCalledWith('/admin/plugins/1/test')
    expect(post).toHaveBeenCalledWith('/admin/plugins/1/ui-session')
    expect(get).toHaveBeenCalledWith('/admin/plugins/1/status')
    await plugins.getConfig(1)
    await plugins.saveConfig(1, { retries: 2 })
    expect(put).toHaveBeenCalledWith('/admin/plugins/1/config', { retries: 2 })
    const file = new File(['plugin'], 'plugin.zip')
    await plugins.upload(file)
    const [url, body, config] = post.mock.calls.at(-1)!
    expect(url).toBe('/admin/plugins/upload')
    expect(body.get('plugin')).toBe(file)
    expect(config).toEqual({ headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 })
    await plugins.remove(1)
    expect(remove).toHaveBeenCalledWith('/admin/plugins/1')
  })

  it('unwraps quality inspection envelopes and preserves list fallbacks', async () => {
    get.mockResolvedValue({ data: { data: { plans: [], settings: {}, questions: [] } } })
    await quality.listQualityPlans()
    expect(get).toHaveBeenLastCalledWith('/admin/quality-inspections')
    const payload = { group_id: 1 } as any
    post.mockResolvedValue({ data: { data: { id: 2 } } })
    await expect(quality.createQualityPlan(payload)).resolves.toEqual({ id: 2 })
    expect(post).toHaveBeenLastCalledWith('/admin/quality-inspections', payload)
    put.mockResolvedValue({ data: { id: 2 } })
    await quality.updateQualityPlan(2, payload)
    await quality.deleteQualityPlan(2)
    await quality.runQualityPlan(2, true)
    expect(post).toHaveBeenLastCalledWith('/admin/quality-inspections/plans/2/run', { confirmed: true })
    get.mockResolvedValueOnce({ data: { runs: [{ id: 3 }] } }).mockResolvedValueOnce({ data: {} })
    await expect(quality.listQualityRuns(2)).resolves.toEqual([{ id: 3 }])
    await expect(quality.listQualityRuns(2)).resolves.toEqual([])
    await quality.getQualityRun(3)
    await quality.getQualityArtifactUrl(4)
    get.mockResolvedValueOnce({ data: { results: [{ id: 4 }] } }).mockResolvedValueOnce({ data: {} })
    await expect(quality.compareQualityResults([4, 5])).resolves.toEqual([{ id: 4 }])
    await expect(quality.compareQualityResults([4, 5])).resolves.toEqual([])
    expect(get).toHaveBeenCalledWith('/admin/quality-inspections/compare', { params: { ids: '4,5' } })
    get.mockResolvedValueOnce({ data: { data: { items: [{ id: 1, name: 'One', platform: 'openai', ignored: true }] } } }).mockResolvedValueOnce({ data: { items: [{ id: 2, name: 'Two', platform: 'anthropic' }] } })
    await expect(quality.listQualityGroupOptions()).resolves.toEqual([{ id: 1, name: 'One', platform: 'openai' }])
    await expect(quality.listQualityGroupOptions()).resolves.toEqual([{ id: 2, name: 'Two', platform: 'anthropic' }])
  })

  it('serializes image-task filters and settings without dropping optional boundaries', async () => {
    await imageTasks.listUserImageTasks({ status: 'done', platform: 'gemini', model: 'm', since: 1, until: 2, limit: 5, offset: 10 })
    const url = get.mock.calls.at(-1)![0] as string
    const params = new URLSearchParams(url.split('?')[1])
    expect(Object.fromEntries(params)).toEqual({ limit: '5', offset: '10', status: 'done', platform: 'gemini', model: 'm', since: '1', until: '2' })
    await imageTasks.listUserImageTasks()
    expect(get.mock.calls.at(-1)![0]).toBe('/image-tasks?limit=20&offset=0')
    await imageTasks.getUserImageTask('a/b', 'small')
    expect(get).toHaveBeenLastCalledWith('/image-tasks/a%2Fb?thumbnail=small')
    await imageTasks.getUserImageTask('a/b')
    expect(get).toHaveBeenLastCalledWith('/image-tasks/a%2Fb')
    await imageTasks.deleteUserImageTask('a/b')
    expect(remove).toHaveBeenCalledWith('/image-tasks/a%2Fb')
    const blob = new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], { type: 'application/zip' })
    get.mockResolvedValueOnce({ data: blob, headers: { 'content-type': 'application/zip' } })
    const downloaded = await imageTasks.downloadUserImageTaskZip('a/b')
    expect(downloaded.size).toBe(4)
    expect(downloaded.type).toBe('application/zip')
    expect(get).toHaveBeenLastCalledWith('/image-tasks/a%2Fb/download', { responseType: 'blob' })
    await imageTasks.getUserImageTaskFilters()
    await imageTasks.getImageTaskModes()
    await imageTasks.getImageTaskSettings()
    const payload = { ordinary_enabled: true }
    put.mockResolvedValue({ data: payload })
    await expect(imageTasks.updateImageTaskSettings(payload)).resolves.toEqual(payload)
    expect(put).toHaveBeenLastCalledWith('/admin/image-tasks/settings', payload)
    await imageTasks.testImageTaskStorage({ bucket: 'bucket' })
    expect(post).toHaveBeenLastCalledWith('/admin/image-tasks/settings/test', { bucket: 'bucket' })
  })
})
