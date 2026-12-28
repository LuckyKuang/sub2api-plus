import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSetup } from '@/lib/vueCompat'

const api = vi.hoisted(() => ({
  showError: vi.fn(),
  gemini: { generateAuthUrl: vi.fn(), exchangeCode: vi.fn(), getCapabilities: vi.fn() },
  accounts: { generateAuthUrl: vi.fn(), exchangeCode: vi.fn(), refreshOpenAIToken: vi.fn() },
  grok: { generateAuthUrl: vi.fn(), exchangeCode: vi.fn(), refreshGrokToken: vi.fn() },
  antigravity: { generateAuthUrl: vi.fn(), exchangeCode: vi.fn(), refreshAntigravityToken: vi.fn() },
  zhipu: { getZhipuOAuthCapabilities: vi.fn(), startZhipuLink: vi.fn(), pollZhipuLink: vi.fn(), exchangeZhipuLink: vi.fn(), createZhipuAccountFromLink: vi.fn() },
  cnOAuthRequest: vi.fn(),
}))
const proxyHint = 'OpenAI OAuth requires a configured proxy; generate a new authorization link if the code expired.'
const stateHint = 'Grok OAuth state does not match this session; paste the callback URL from the same authorization link.'
vi.mock('@/api/admin', () => ({ adminAPI: { gemini: api.gemini, accounts: api.accounts, grok: api.grok, antigravity: api.antigravity } }))
vi.mock('@/api/admin/zhipu', () => api.zhipu)
vi.mock('@/api/admin/cnOAuth', () => ({ cnOAuthRequest: api.cnOAuthRequest }))
vi.mock('@/lib/vueCompatServices', () => ({ useAppStore: () => ({ showError: api.showError }) }))
vi.mock('@/lib/vueCompat', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/vueCompat')>(),
  useI18n: () => ({ t: (key: string) => ({
    'admin.accounts.oauth.openai.errors.OPENAI_OAUTH_PROXY_REQUIRED': proxyHint,
    'admin.accounts.oauth.grok.errors.GROK_OAUTH_INVALID_STATE': stateHint,
  }[key] ?? key) }),
}))

import { useGeminiOAuth } from '@/lib/vue_useGeminiOAuth'
import { useOpenAIOAuth } from '@/lib/vue_useOpenAIOAuth'
import { useGrokOAuth } from '@/lib/vue_useGrokOAuth'
import { useAntigravityOAuth } from '@/lib/vue_useAntigravityOAuth'
import { useZhipuOAuth, zhipuPlanKindLabels, zhipuPlanNeedsTeamScope } from '@/lib/vue_useZhipuOAuth'
import { useCNOAuth } from '@/lib/vueCNOAuth'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
  vi.clearAllMocks()
})
afterEach(async () => {
  cleanup()
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  vi.useRealTimers()
})

// Error payloads must preserve actionable API feedback rather than hiding it
// behind a generic localized failure; retry clears all stale authorization state.
describe('Gemini authorization URL errors', () => {
  it.each([
    [{ status: 400, message: 'Selected proxy is unavailable' }, 'Selected proxy is unavailable'],
    [{ response: { data: { detail: 'OAuth is not configured' } } }, 'OAuth is not configured'],
    [{}, 'admin.accounts.oauth.gemini.failedToGenerateUrl'],
    [null, 'admin.accounts.oauth.gemini.failedToGenerateUrl'],
  ])('preserves useful API feedback for %j', async (error, expected) => {
    api.gemini.generateAuthUrl.mockRejectedValue(error)
    const { result } = renderHook(() => useSetup(() => useGeminiOAuth()))
    await act(async () => { expect(await result.current.generateAuthUrl(7)).toBe(false) })
    expect(result.current.error.value).toBe(expected)
    expect(api.showError).toHaveBeenCalledWith(expected)
    expect(result.current.loading.value).toBe(false)
    expect(result.current.authUrl.value).toBe('')
  })

  it('can retry successfully after an error and trims project identity', async () => {
    api.gemini.generateAuthUrl.mockRejectedValueOnce({ message: 'Temporary failure' }).mockResolvedValueOnce({ auth_url: 'https://example.com/auth', session_id: 'session', state: 'state' })
    const { result } = renderHook(() => useSetup(() => useGeminiOAuth()))
    await act(async () => { expect(await result.current.generateAuthUrl(7)).toBe(false) })
    await act(async () => { expect(await result.current.generateAuthUrl(7, ' project ')).toBe(true) })
    expect(result.current.error.value).toBe('')
    expect(result.current.authUrl.value).toBe('https://example.com/auth')
    expect(result.current.sessionId.value).toBe('session')
    expect(result.current.state.value).toBe('state')
    expect(api.gemini.generateAuthUrl).toHaveBeenLastCalledWith({ proxy_id: 7, project_id: 'project' })
  })
})

describe('OpenAI credential and proxy contracts', () => {
  it('keeps a returned client_id and access/refresh tokens', () => {
    const { result } = renderHook(() => useSetup(() => useOpenAIOAuth()))
    const creds = result.current.buildCredentials({ access_token: 'at', refresh_token: 'rt', client_id: 'app_test_client', expires_at: 1700000000 })
    expect(creds).toMatchObject({ client_id: 'app_test_client', access_token: 'at', refresh_token: 'rt' })
  })

  it('does not invent client_id for legacy responses', () => {
    const { result } = renderHook(() => useSetup(() => useOpenAIOAuth()))
    const creds = result.current.buildCredentials({ access_token: 'at', refresh_token: 'rt', expires_at: 1700000000 })
    expect(creds).not.toHaveProperty('client_id')
    expect(creds).toMatchObject({ access_token: 'at', refresh_token: 'rt' })
  })

  it('preserves ChatGPT plan and subscription expiration', () => {
    const { result } = renderHook(() => useSetup(() => useOpenAIOAuth()))
    const creds = result.current.buildCredentials({ access_token: 'at', refresh_token: 'rt', expires_at: 1700000000, plan_type: 'team', subscription_expires_at: '2026-07-20T19:22:48+00:00' })
    expect(creds).toMatchObject({ plan_type: 'team', subscription_expires_at: '2026-07-20T19:22:48+00:00' })
  })

  it('shows the proxy recovery hint when exchange fails without a proxy', async () => {
    api.accounts.exchangeCode.mockRejectedValue({ status: 502, reason: 'OPENAI_OAUTH_PROXY_REQUIRED', message: 'no proxy configured' })
    const { result } = renderHook(() => useSetup(() => useOpenAIOAuth()))
    await act(async () => { expect(await result.current.exchangeAuthCode('code', 'session-id', 'state')).toBeNull() })
    expect(result.current.error.value).toBe(proxyHint)
    expect(api.showError).toHaveBeenCalledWith(proxyHint)
  })
})

describe('Grok OAuth security and credential shape', () => {
  it('shows the structured state mismatch recovery hint', async () => {
    api.grok.exchangeCode.mockRejectedValue({ status: 400, reason: 'GROK_OAUTH_INVALID_STATE', message: 'invalid oauth state' })
    const { result } = renderHook(() => useSetup(() => useGrokOAuth()))
    await act(async () => { expect(await result.current.exchangeAuthCode({ code: 'code', sessionId: 'session-id', state: 'wrong-state' })).toBeNull() })
    expect(result.current.error.value).toBe(stateHint)
  })

  it('builds credentials without forcing base_url or leaking browser secrets', () => {
    const { result } = renderHook(() => useSetup(() => useGrokOAuth()))
    const credentials = result.current.buildCredentials({ access_token: 'access-token', token_type: 'Bearer', expires_at: 1900000000, client_id: 'client-id', scope: 'openid grok-cli:access', email: 'grok@example.com', password: 'secret', sso_token: 'cookie', sso: 'cookie', 'sso-rw': 'cookie' })
    expect(credentials).toMatchObject({ access_token: 'access-token', email: 'grok@example.com' })
    expect(credentials.base_url).toBeUndefined()
    for (const key of ['password', 'sso_token', 'sso', 'sso-rw']) expect(credentials).not.toHaveProperty(key)
  })
})

describe('Antigravity credentials and subscription metadata', () => {
  it.each([
    [{ access_token: 'access-token', expires_at: 1900000000 }, 'submitted-refresh-token'],
    [{ access_token: 'access-token', refresh_token: 'rotated-refresh-token', expires_at: 1900000000 }, 'rotated-refresh-token'],
  ])('selects the usable refresh token for %j', (token, expected) => {
    const { result } = renderHook(() => useSetup(() => useAntigravityOAuth()))
    expect(result.current.buildCredentials(token, 'submitted-refresh-token').refresh_token).toBe(expected)
  })

  it.each(['pro', 'ultra', 'free'])('preserves upstream %s plan metadata', plan => {
    const { result } = renderHook(() => useSetup(() => useAntigravityOAuth()))
    expect(result.current.buildCredentials({ plan_type: plan }).plan_type).toBe(plan)
  })

  it('does not invent a plan when discovery is unavailable', () => {
    const { result } = renderHook(() => useSetup(() => useAntigravityOAuth()))
    expect(result.current.buildCredentials({})).not.toHaveProperty('plan_type')
  })
})

const zhipuSession = { session_id: 's-1', provider: 'bigmodel' as const, authorize_url: 'https://bigmodel.cn/login?appId=zcode&state=st-1', expires_at: '2026-01-01T00:10:00Z', interval_seconds: 2 }
const zhipuReady = { provider: 'bigmodel' as const, access_token: 'bm-token', refresh_token: 'rt', zcode_jwt_token: 'zcode-jwt', user: { user_id: 'u-1', user_name: 'Ada' } }
const zhipu = () => renderHook(() => useSetup(() => useZhipuOAuth()))

// Server owns polling credentials. Timer work must stop on ready/expiry/dispose;
// cancelled responses must never restore credentials or create accounts.
describe('Zhipu link polling and account creation', () => {
  beforeEach(() => {
    api.zhipu.getZhipuOAuthCapabilities.mockResolvedValue({ enabled: true, providers: ['bigmodel', 'zai'], plan_kinds: ['individual-coding-plan', 'team-coding-plan', 'start-plan', 'off-peak'], supported_plan_kinds: ['individual-coding-plan', 'team-coding-plan', 'start-plan', 'off-peak'], handshake_url: 'https://zcode.z.ai/api/v1' })
    api.zhipu.startZhipuLink.mockResolvedValue(zhipuSession)
    api.zhipu.pollZhipuLink.mockResolvedValue({ pending: true })
  })

  it('starts a link and polls only at the server-provided interval', async () => {
    const { result } = zhipu()
    await act(async () => { expect(await result.current.startLink('bigmodel')).toBe(true) })
    expect(api.zhipu.startZhipuLink).toHaveBeenCalledWith({ provider: 'bigmodel' })
    expect(result.current.session.value?.session_id).toBe('s-1')
    expect(result.current.polling.value).toBe(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(1999) })
    expect(api.zhipu.pollZhipuLink).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(api.zhipu.pollZhipuLink).toHaveBeenCalledWith('s-1')
  })

  it('stops polling once ready credentials arrive', async () => {
    api.zhipu.pollZhipuLink.mockResolvedValue({ pending: false, ready: zhipuReady })
    const { result } = zhipu()
    await act(async () => { await result.current.startLink('bigmodel') })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(result.current.ready.value?.access_token).toBe('bm-token')
    expect(result.current.polling.value).toBe(false)
    api.zhipu.pollZhipuLink.mockClear()
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(api.zhipu.pollZhipuLink).not.toHaveBeenCalled()
  })

  it('keeps polling after transient failures', async () => {
    api.zhipu.pollZhipuLink.mockRejectedValueOnce(new Error('gateway unavailable')).mockResolvedValueOnce({ pending: false, ready: zhipuReady })
    const { result } = zhipu()
    await act(async () => { await result.current.startLink('bigmodel') })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(result.current.error.value).toBe('gateway unavailable')
    expect(result.current.session.value?.session_id).toBe('s-1')
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(result.current.ready.value?.access_token).toBe('bm-token')
  })

  it('stops polling on disposal', async () => {
    const { result, unmount } = zhipu()
    await act(async () => { await result.current.startLink('bigmodel') })
    unmount()
    api.zhipu.pollZhipuLink.mockClear()
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(api.zhipu.pollZhipuLink).not.toHaveBeenCalled()
  })

  it('redeems a pasted callback and stops polling', async () => {
    const { result } = zhipu()
    await act(async () => { await result.current.startLink('zai') })
    api.zhipu.exchangeZhipuLink.mockResolvedValue({ pending: false, ready: { ...zhipuReady, provider: 'zai' } })
    await act(async () => { expect(await result.current.exchangeLink('https://zcode.z.ai/app/oauth/login?code=c&state=s')).toBe(true) })
    expect(api.zhipu.exchangeZhipuLink).toHaveBeenCalledWith('s-1', 'https://zcode.z.ai/app/oauth/login?code=c&state=s', undefined)
    expect(result.current.ready.value?.provider).toBe('zai')
    api.zhipu.pollZhipuLink.mockClear()
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(api.zhipu.pollZhipuLink).not.toHaveBeenCalled()
  })

  it('rejects empty callbacks and unauthorized creates without writing', async () => {
    const { result } = zhipu()
    await act(async () => { expect(await result.current.createAccount({ plan_kind: 'individual-coding-plan' })).toBe(false) })
    expect(result.current.error.value).toContain('Authorize')
    await act(async () => { await result.current.startLink('bigmodel') })
    await act(async () => { expect(await result.current.exchangeLink('   ')).toBe(false) })
    expect(result.current.error.value).toContain('required')
    expect(api.zhipu.createZhipuAccountFromLink).not.toHaveBeenCalled()
  })

  it('creates from server-held token material and clears the session', async () => {
    const { result } = zhipu()
    api.zhipu.pollZhipuLink.mockResolvedValue({ pending: false, ready: zhipuReady })
    api.zhipu.createZhipuAccountFromLink.mockResolvedValue({})
    await act(async () => { await result.current.startLink('bigmodel'); await result.current.pollOnce() })
    await act(async () => { expect(await result.current.createAccount({ name: 'GLM', plan_kind: 'individual-coding-plan', concurrency: 3 })).toBe(true) })
    expect(api.zhipu.createZhipuAccountFromLink).toHaveBeenCalledWith({ name: 'GLM', plan_kind: 'individual-coding-plan', concurrency: 3, session_id: 's-1', provider: 'bigmodel', access_token: 'bm-token', refresh_token: 'rt', zcode_jwt_token: 'zcode-jwt' })
    expect(result.current.session.value).toBeUndefined()
  })

  it('surfaces server messages and ignores a late cancelled start', async () => {
    const { result } = zhipu()
    api.zhipu.startZhipuLink.mockRejectedValueOnce({ response: { data: { message: 'plan cannot be linked yet' } } })
    await act(async () => { expect(await result.current.startLink('bigmodel')).toBe(false) })
    expect(result.current.error.value).toBe('plan cannot be linked yet')
    let resolve!: (value: typeof zhipuSession) => void
    api.zhipu.startZhipuLink.mockReturnValueOnce(new Promise(done => { resolve = done }))
    let pending!: Promise<boolean>
    act(() => { pending = result.current.startLink('bigmodel') })
    act(() => result.current.cancelLink())
    await act(async () => { resolve(zhipuSession); expect(await pending).toBe(false) })
    expect(result.current.session.value).toBeUndefined()
    expect(result.current.loading.value).toBe(false)
  })

  it('deduplicates polls and discards their responses after cancellation', async () => {
    const { result } = zhipu()
    await act(async () => { await result.current.startLink('bigmodel') })
    let resolve!: (value: { pending: boolean; ready: typeof zhipuReady }) => void
    api.zhipu.pollZhipuLink.mockReturnValueOnce(new Promise(done => { resolve = done }))
    let first!: ReturnType<typeof result.current.pollOnce>
    let second!: ReturnType<typeof result.current.pollOnce>
    act(() => { first = result.current.pollOnce(); second = result.current.pollOnce() })
    expect(api.zhipu.pollZhipuLink).toHaveBeenCalledTimes(1)
    act(() => result.current.cancelLink())
    await act(async () => { resolve({ pending: false, ready: zhipuReady }); await Promise.all([first, second]) })
    expect(result.current.ready.value).toBeUndefined()
    expect(result.current.session.value).toBeUndefined()
  })

  it('expires ready credentials and forbids their submission', async () => {
    const { result } = zhipu()
    api.zhipu.pollZhipuLink.mockResolvedValue({ pending: false, ready: zhipuReady })
    await act(async () => { await result.current.startLink('bigmodel'); await result.current.pollOnce() })
    await act(async () => { await vi.advanceTimersByTimeAsync(600000) })
    expect(result.current.expired.value).toBe(true)
    expect(result.current.ready.value).toBeUndefined()
    await act(async () => { expect(await result.current.createAccount({ plan_kind: 'start-plan' })).toBe(false) })
    expect(api.zhipu.createZhipuAccountFromLink).not.toHaveBeenCalled()
  })

  it('stops retrying terminal poll rejection', async () => {
    const { result } = zhipu()
    api.zhipu.pollZhipuLink.mockRejectedValue({ response: { status: 400, data: { message: 'Authorization denied' } } })
    await act(async () => { await result.current.startLink('bigmodel') })
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(api.zhipu.pollZhipuLink).toHaveBeenCalledTimes(1)
    expect(result.current.session.value).toBeUndefined()
    expect(result.current.error.value).toBe('Authorization denied')
  })

  it('resumes polling after failed exchange and ignores late cancelled exchanges', async () => {
    const { result } = zhipu()
    await act(async () => { await result.current.startLink('bigmodel') })
    api.zhipu.exchangeZhipuLink.mockRejectedValueOnce(new Error('Invalid code'))
    await act(async () => { expect(await result.current.exchangeLink('bad-code')).toBe(false) })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(api.zhipu.pollZhipuLink).toHaveBeenCalledTimes(1)
    let resolve!: (value: { pending: boolean; ready: typeof zhipuReady }) => void
    api.zhipu.exchangeZhipuLink.mockReturnValueOnce(new Promise(done => { resolve = done }))
    let pending!: Promise<boolean>
    act(() => { pending = result.current.exchangeLink('code') })
    act(() => result.current.cancelLink())
    await act(async () => { resolve({ pending: false, ready: zhipuReady }); expect(await pending).toBe(false) })
    expect(result.current.ready.value).toBeUndefined()
  })

  it('reports accepted create even when its response arrives after expiry', async () => {
    const { result } = zhipu()
    api.zhipu.pollZhipuLink.mockResolvedValue({ pending: false, ready: zhipuReady })
    await act(async () => { await result.current.startLink('bigmodel'); await result.current.pollOnce() })
    let resolve!: (value: Record<string, never>) => void
    api.zhipu.createZhipuAccountFromLink.mockReturnValueOnce(new Promise(done => { resolve = done }))
    let pending!: Promise<boolean>
    act(() => { pending = result.current.createAccount({ plan_kind: 'start-plan' }) })
    await act(async () => { expect(await result.current.createAccount({ plan_kind: 'start-plan' })).toBe(false) })
    await act(async () => { await vi.advanceTimersByTimeAsync(600000); resolve({}); expect(await pending).toBe(true) })
    expect(api.zhipu.createZhipuAccountFromLink).toHaveBeenCalledTimes(1)
  })

  it('exposes plan-kind metadata', () => {
    expect(zhipuPlanKindLabels['off-peak']).toBe('Off-peak Idle Plan')
    expect(zhipuPlanNeedsTeamScope('team-coding-plan')).toBe(true)
    expect(zhipuPlanNeedsTeamScope('individual-coding-plan')).toBe(false)
    expect(zhipuPlanNeedsTeamScope('off-peak')).toBe(false)
  })
})

const cnPending = (): { session_id: string; authorize_url: string; user_code: string; expires_at: string; interval_seconds: number; status: string } => ({ session_id: 'session', authorize_url: 'https://auth.kimi.com/verify', user_code: 'CODE', expires_at: new Date(Date.now() + 60000).toISOString(), interval_seconds: 2, status: 'pending' })

describe('native OAuth login lifecycle', () => {
  beforeEach(async () => {
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    api.cnOAuthRequest.mockReset().mockResolvedValue(cnPending())
  })

  it('polls Step cloud and stops as soon as the server grant is ready', async () => {
    const { result } = renderHook(() => useSetup(() => useCNOAuth('stepfun')))
    await act(async () => { await result.current.start({ region: 'global' }) })
    api.cnOAuthRequest.mockResolvedValueOnce({ ...cnPending(), status: 'ready' })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(api.cnOAuthRequest).toHaveBeenLastCalledWith('stepfun', 'poll', { session_id: 'session' })
    expect(result.current.session.value?.status).toBe('ready')
    const calls = api.cnOAuthRequest.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(api.cnOAuthRequest).toHaveBeenCalledTimes(calls)
  })

  it('uses server slow-down intervals and completes without exposing secrets', async () => {
    const { result } = renderHook(() => useSetup(() => useCNOAuth('kimi')))
    await act(async () => { await result.current.start({ region: 'global', proxy_id: 3 }) })
    api.cnOAuthRequest.mockResolvedValueOnce({ ...cnPending(), interval_seconds: 7 })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    const count = api.cnOAuthRequest.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(6000) })
    expect(api.cnOAuthRequest).toHaveBeenCalledTimes(count)
    api.cnOAuthRequest.mockResolvedValueOnce({ ...cnPending(), status: 'ready' })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    api.cnOAuthRequest.mockResolvedValueOnce({ ...cnPending(), status: 'completed', account_id: 42 })
    await act(async () => { expect(await result.current.complete({ name: 'Kimi', group_ids: [2] })).toBe(42) })
    expect(api.cnOAuthRequest).toHaveBeenLastCalledWith('kimi', 'complete', { session_id: 'session', name: 'Kimi', group_ids: [2] })
    expect(JSON.stringify(result.current.session.value)).not.toContain('token')
    expect(api.cnOAuthRequest).not.toHaveBeenCalledWith('kimi', 'cancel', expect.anything())
  })

  it('cancels a late start after disposal and ignores late cancelled polls', async () => {
    let resolve!: (value: ReturnType<typeof cnPending>) => void
    api.cnOAuthRequest.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const { result, unmount } = renderHook(() => useSetup(() => useCNOAuth('kimi')))
    let starting!: ReturnType<typeof result.current.start>
    act(() => { starting = result.current.start({ region: 'cn' }) })
    unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    await act(async () => { resolve(cnPending()); await starting })
    expect(result.current.session.value).toBeNull()
    expect(api.cnOAuthRequest).toHaveBeenLastCalledWith('kimi', 'cancel', { session_id: 'session' })
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(api.cnOAuthRequest).toHaveBeenCalledTimes(2)
  })

  it('ignores cancelled poll results and stops at expiry', async () => {
    const { result } = renderHook(() => useSetup(() => useCNOAuth('minimax')))
    await act(async () => { await result.current.start({ region: 'cn' }) })
    let resolve!: (value: ReturnType<typeof cnPending>) => void
    api.cnOAuthRequest.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    let polling!: ReturnType<typeof result.current.advance>
    act(() => { polling = result.current.advance() })
    act(() => result.current.cancel())
    await act(async () => { resolve({ ...cnPending(), status: 'ready' }); await polling })
    expect(result.current.session.value).toBeNull()
    api.cnOAuthRequest.mockResolvedValueOnce({ ...cnPending(), expires_at: new Date(Date.now() + 1000).toISOString() })
    await act(async () => { await result.current.start({ region: 'cn' }) })
    const count = api.cnOAuthRequest.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(result.current.expired.value).toBe(true)
    expect(api.cnOAuthRequest).toHaveBeenCalledTimes(count)
  })

  it('exchanges DeepSeek callbacks explicitly without polling and surfaces denial', async () => {
    const { result } = renderHook(() => useSetup(() => useCNOAuth('deepseek')))
    await act(async () => { await result.current.start({ region: 'cn', account_id: 42 }) })
    const callsAfterStart = api.cnOAuthRequest.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(api.cnOAuthRequest).toHaveBeenCalledTimes(callsAfterStart)
    expect(api.cnOAuthRequest.mock.calls.some(([, action]) => action === 'poll')).toBe(false)
    api.cnOAuthRequest.mockResolvedValueOnce({ ...cnPending(), status: 'cancelled' })
    await act(async () => { await result.current.advance('http://127.0.0.1:53682/oauth/callback?code=c&state=s') })
    expect(api.cnOAuthRequest).toHaveBeenLastCalledWith('deepseek', 'exchange', { session_id: 'session', callback: 'http://127.0.0.1:53682/oauth/callback?code=c&state=s' })
    expect(result.current.failed.value).toBe(true)
  })
})
