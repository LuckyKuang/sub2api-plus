import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminGroup, CreateAccountRequest, Proxy } from '@/types'
import CreateAccountModal from '@/components/account/CreateAccountModal'
import ZhipuLinkPanel from '@/components/account/ZhipuLinkPanel'

const api = vi.hoisted(() => ({
  capabilities: vi.fn(), start: vi.fn(), poll: vi.fn(), exchange: vi.fn(), create: vi.fn(),
  generateAuthUrl: vi.fn(), exchangeCode: vi.fn(), refresh: vi.fn(), password: vi.fn(), sso: vi.fn(),
  accountCreate: vi.fn(), sync: vi.fn(), startDevice: vi.fn(), pollDevice: vi.fn(),
  error: vi.fn(), success: vi.fn(), warning: vi.fn(), close: vi.fn(), created: vi.fn(),
}))
vi.mock('@/api/admin/zhipu', () => ({
  getZhipuOAuthCapabilities: api.capabilities, startZhipuLink: api.start, pollZhipuLink: api.poll,
  exchangeZhipuLink: api.exchange, createZhipuAccountFromLink: api.create,
}))
vi.mock('@/api/admin', () => ({ adminAPI: {
  accounts: {
    generateAuthUrl: api.generateAuthUrl, exchangeCode: api.exchangeCode, refreshOpenAIToken: api.refresh,
    create: api.accountCreate, syncUpstreamModels: api.sync,
    startOpenAIDeviceCode: api.startDevice, pollOpenAIDeviceCode: api.pollDevice,
    importCodexSession: vi.fn(), createOpenAICodexPAT: vi.fn(), checkMixedChannelRisk: vi.fn().mockResolvedValue({ has_risk: false }),
  },
  grok: { generateAuthUrl: api.generateAuthUrl, exchangeCode: api.exchangeCode, refreshGrokToken: api.refresh, authorizePassword: api.password, createFromSSO: api.sso, getCapabilities: vi.fn().mockResolvedValue({ password_auth_enabled: false }) },
  settings: { getSettings: vi.fn().mockResolvedValue({}), getWebSearchEmulationConfig: vi.fn().mockResolvedValue({ enabled: false, providers: [] }) },
  tlsFingerprintProfiles: { list: vi.fn().mockResolvedValue([]) },
} }))
vi.mock('@/api/admin/codexCliRuntime', () => ({ getCodexCLIRuntime: vi.fn().mockResolvedValue({ execution_available: false, bridge_enabled: false }) }))
vi.mock('@/api/admin/accounts', () => ({ default: { syncUpstreamModelsPreview: vi.fn() }, getAntigravityDefaultModelMapping: vi.fn().mockResolvedValue([]) }))
vi.mock('@/lib/vueCompatServices', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/vueCompatServices')>(),
  useAppStore: () => ({ showError: api.error, showSuccess: api.success, showWarning: api.warning, showInfo: vi.fn() }),
  useAuthStore: () => ({ isSimpleMode: true }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
// Password auth is capability-hidden; exercise the retained parent event without claiming a visible control.
vi.mock('@/components/account/OAuthAuthorizationFlow', async importOriginal => {
  const { default: Flow } = await importOriginal<typeof import('@/components/account/OAuthAuthorizationFlow')>()
  return { default: (props: React.ComponentProps<typeof Flow>) => <>
    <button type="button" onClick={() => props.onAuthorizePassword?.(['first@example.test----first-secret', 'second@example.test----second-secret'].join(String.fromCharCode(10)))}>test-password-event</button>
    <Flow {...props} />
  </> }
})
vi.mock('@/components/common/DateTimePicker', () => ({ DateTimePicker: () => null }))
vi.mock('@/components/account/HeaderOverrideEditor', () => ({ default: () => null }))
vi.mock('@/components/account/OutboundIdentityEditor', () => ({ default: () => null }))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}
function session(id: string) {
  return { session_id: id, provider: 'bigmodel', authorize_url: `https://bigmodel.example/authorize?state=${id}`,
    expires_at: new Date(Date.now() + 60000).toISOString(), interval_seconds: 2 }
}
const ready = { provider: 'bigmodel', access_token: 'old-zcode-token', zcode_jwt_token: 'old-zcode-jwt', user: { user_id: 'old-user' } }

beforeEach(() => {
  vi.clearAllMocks()
  api.capabilities.mockResolvedValue({ enabled: true, providers: ['bigmodel'], plan_kinds: ['individual-coding-plan'], supported_plan_kinds: ['individual-coding-plan'] })
  api.start.mockImplementation(async body => session(`route-${body.proxy_id}`))
  api.poll.mockResolvedValue({ pending: true })
  api.exchange.mockResolvedValue({ pending: true })
  api.create.mockResolvedValue({ id: 88 })
  api.generateAuthUrl.mockImplementation(async (endpointOrBody, body) => { const payload = body ?? endpointOrBody; return { session_id: `route-${payload.proxy_id}`, state: `state-${payload.proxy_id}`, auth_url: `https://login.example/authorize?state=state-${payload.proxy_id}` } })
  api.exchangeCode.mockResolvedValue({ access_token: 'current-access', refresh_token: 'current-refresh', expires_at: 1999999999 })
  api.refresh.mockResolvedValue({ access_token: 'current-access', refresh_token: 'current-refresh', expires_at: 1999999999 })
  api.password.mockResolvedValue({ access_token: 'current-access', refresh_token: 'current-refresh', expires_at: 1999999999 })
  api.sso.mockResolvedValue({ created: [{ id: 81 }], failed: [] })
  api.accountCreate.mockImplementation(async (body: CreateAccountRequest) => ({ ...body, id: 81 }))
  api.sync.mockResolvedValue({ models: [], metadata: {} })
  api.startDevice.mockResolvedValue({ session_id: 'old-device', user_code: 'OLD-DEVICE-CODE', verification_url: 'https://login.example/device', interval_seconds: 1 })
  api.pollDevice.mockResolvedValue({ pending: true })
})
afterEach(() => vi.useRealTimers())
async function settle() {
  await act(async () => { await Promise.resolve() })
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  await act(async () => { await Promise.resolve() })
}
async function open() {
  const created = vi.fn()
  const view = render(<ZhipuLinkPanel proxyId={31} onCreated={created} />)
  await settle()
  expect(api.capabilities).toHaveBeenCalledOnce()
  expect(screen.getByTestId('zhipu-link-start')).toBeInTheDocument()
  fireEvent.click(screen.getByTestId('zhipu-link-start'))
  await settle()
  return { ...view, created }
}

const proxies = [31, 32].map(id => ({ id, name: `Route ${id}`, host: `route${id}.example`, protocol: 'http', port: 8080, status: 'active' })) as Proxy[]
function openModal() {
  return render(<CreateAccountModal show proxies={proxies} groups={[] as AdminGroup[]} onClose={api.close} onCreated={api.created} />)
}
async function clickText(text: string) {
  const element = Array.from(document.querySelectorAll('button')).find(candidate => candidate.textContent?.trim() === text)
  expect(element, `button ${text}; available: ${Array.from(document.querySelectorAll('button')).map(candidate => candidate.textContent).join('|')}`).toBeDefined()
  await act(async () => { fireEvent.click(element!) })
}
async function input(element: Element, value: string) {
  await act(async () => { fireEvent.input(element, { target: { value } }) })
}
async function chooseRoute(id: number) {
  await act(async () => { fireEvent.click(document.querySelector('[data-proxy-selector] .select-trigger')!) })
  const option = Array.from(document.querySelectorAll('[data-proxy-selector] .select-option')).find(candidate => candidate.textContent?.includes(`Route ${id}`))
  expect(option, document.querySelector('[data-proxy-selector]')?.outerHTML).toBeDefined()
  await act(async () => { fireEvent.click(option!) })
}
async function enterFlow(platform: 'openai' | 'grok', route = 31) {
  await clickText(platform === 'openai' ? 'OpenAI' : 'Grok')
  await input(screen.getByPlaceholderText('admin.accounts.enterAccountName'), 'Current account')
  await chooseRoute(route)
  await act(async () => { fireEvent.submit(document.querySelector('form#create-account-form')!) })
  expect(screen.getByPlaceholderText(`admin.accounts.oauth.${platform}.authCodePlaceholder`)).toBeVisible()
}
async function generateURL(platform: 'openai' | 'grok') {
  await clickText(`admin.accounts.oauth.${platform}.generateAuthUrl`)
}
function authURL() { return screen.getByDisplayValue(/^https:\/\/login\.example\//) as HTMLInputElement }
async function changeRoute(platform: 'openai' | 'grok') {
  await clickText('common.back')
  await chooseRoute(32)
  await act(async () => { fireEvent.submit(document.querySelector('form#create-account-form')!) })
  expect(screen.getByPlaceholderText(`admin.accounts.oauth.${platform}.authCodePlaceholder`)).toBeVisible()
}
async function enterCallback(platform: 'openai' | 'grok', state: string) {
  await input(screen.getByPlaceholderText(`admin.accounts.oauth.${platform}.authCodePlaceholder`), `http://localhost/callback?code=old-code&state=${state}`)
  await clickText('admin.accounts.oauth.completeAuth')
}
function payload(index = 0) { return api.accountCreate.mock.calls[index]?.[0] as CreateAccountRequest }

// A login belongs to the modal generation, account form and captured proxy.
// Returning to basic settings, closing or replacing it revokes the UI's right
// to publish its URL/token or create an account from a late response. These
// requirements hold even if a server finishes an already-issued request.
describe('OAuth proxy change and late browser callback isolation', () => {
  it.each(['openai', 'grok'] as const)('%s ignores a late URL when the user starts on another route', async platform => {
    const old = deferred<{ session_id: string; state: string; auth_url: string }>()
    api.generateAuthUrl.mockImplementation((endpointOrBody, body) => (body ?? endpointOrBody).proxy_id === 31 ? old.promise : Promise.resolve({ session_id: 'new-session', state: 'new-state', auth_url: 'https://login.example/current?state=new-state' }))
    openModal()
    await enterFlow(platform)
    await generateURL(platform)
    await changeRoute(platform)
    await generateURL(platform)
    expect(authURL().value).toContain('/current')
    await act(async () => { old.resolve({ session_id: 'old-session', state: 'old-state', auth_url: 'https://login.example/old?state=old-state' }) })
    expect(authURL().value).toContain('/current')
    expect(api.accountCreate).not.toHaveBeenCalled()
  })

  it.each(['openai', 'grok'] as const)('%s cannot create from a late exchange after a route change, and the replacement can finish', async platform => {
    const old = deferred<object>()
    api.exchangeCode.mockImplementation((endpointOrBody, body) => (body ?? endpointOrBody).session_id === 'route-31' ? old.promise : Promise.resolve({ access_token: 'new-access', refresh_token: 'new-refresh', expires_at: 1999999999 }))
    openModal()
    await enterFlow(platform)
    await generateURL(platform)
    await enterCallback(platform, 'state-31')
    expect(api.exchangeCode).toHaveBeenCalledOnce()
    expect(api.exchangeCode.mock.calls[0]![platform === 'openai' ? 1 : 0]).toMatchObject({ session_id: 'route-31', state: 'state-31', proxy_id: 31 })
    await changeRoute(platform)
    await generateURL(platform)
    await act(async () => { old.resolve({ access_token: 'old-access', refresh_token: 'old-refresh', expires_at: 1999999999 }) })
    expect(api.accountCreate).not.toHaveBeenCalled()
    expect(api.created).not.toHaveBeenCalled()
    await enterCallback(platform, 'state-32')
    expect(api.accountCreate).toHaveBeenCalledOnce()
    expect(payload()).toMatchObject({ platform, proxy_id: 32, name: 'Current account', credentials: { access_token: 'new-access', refresh_token: 'new-refresh' } })
    expect(api.created).toHaveBeenCalledOnce()
  })

  it.each(['openai', 'grok'] as const)('%s stops an old RT batch before any second validation or account write', async platform => {
    const old = deferred<object>()
    api.refresh.mockReturnValue(old.promise)
    openModal()
    await enterFlow(platform)
    await act(async () => { fireEvent.click(screen.getByDisplayValue('refresh_token')) })
    await input(screen.getByPlaceholderText(`admin.accounts.oauth.${platform}.refreshTokenPlaceholder`), 'old-first-rt\nold-second-rt')
    await clickText(`admin.accounts.oauth.${platform}.validateAndCreate`)
    expect(api.refresh).toHaveBeenCalledOnce()
    await changeRoute(platform)
    await generateURL(platform)
    await act(async () => { old.resolve({ access_token: 'old-access', refresh_token: 'old-refresh', expires_at: 1999999999 }) })
    expect(api.refresh).toHaveBeenCalledOnce()
    expect(api.accountCreate).not.toHaveBeenCalled()
    expect(api.created).not.toHaveBeenCalled()
    expect(api.error).not.toHaveBeenCalled()
  })

  it.each(['openai', 'grok'] as const)('%s cannot create from an exchange after the dialog closes', async platform => {
    const old = deferred<object>()
    api.exchangeCode.mockReturnValue(old.promise)
    const view = openModal()
    await enterFlow(platform)
    await generateURL(platform)
    await enterCallback(platform, 'state-31')
    view.rerender(<CreateAccountModal show={false} proxies={proxies} groups={[] as AdminGroup[]} onClose={api.close} onCreated={api.created} />)
    await act(async () => { old.resolve({ access_token: 'old-access', refresh_token: 'old-refresh', expires_at: 1999999999 }) })
    expect(api.accountCreate).not.toHaveBeenCalled()
    expect(api.created).not.toHaveBeenCalled()
  })
})

describe('Grok independent import and saved-account completion boundaries', () => {
  it('stops the old password batch after its route is replaced', async () => {
    const old = deferred<object>()
    api.password.mockReturnValue(old.promise)
    openModal()
    await enterFlow('grok')
    // The capability-controlled password UI is hidden; this invokes its retained parent handler.
    await clickText('test-password-event')
    expect(api.password).toHaveBeenCalledOnce()
    expect(api.password.mock.calls[0]).toEqual(['first@example.test----first-secret', 31])
    await changeRoute('grok')
    await generateURL('grok')
    await act(async () => { old.resolve({ access_token: 'old-password-token', refresh_token: 'old-password-refresh', expires_at: 1999999999 }) })
    expect(api.password).toHaveBeenCalledOnce()
    expect(api.accountCreate).not.toHaveBeenCalled()
    expect(api.created).not.toHaveBeenCalled()
    expect(api.close).not.toHaveBeenCalled()
    expect(api.error).not.toHaveBeenCalled()
    expect(api.success).not.toHaveBeenCalled()
  })

  it.each(['success', 'failure'] as const)('ignores an old SSO import %s after the replacement authorization starts', async outcome => {
    const old = deferred<object>()
    api.sso.mockReturnValue(old.promise)
    openModal()
    await enterFlow('grok')
    await act(async () => { fireEvent.click(screen.getByDisplayValue('sso_cookie')) })
    await input(screen.getByPlaceholderText('admin.accounts.oauth.grok.ssoCookiePlaceholder'), 'old-ephemeral-sso')
    await clickText('admin.accounts.oauth.grok.convertSSOAndCreate')
    expect(api.sso).toHaveBeenCalledOnce()
    expect(api.sso.mock.calls[0]![0]).toMatchObject({ proxy_id: 31, sso_tokens: ['old-ephemeral-sso'] })
    await changeRoute('grok')
    const replacement = deferred<{ session_id: string; state: string; auth_url: string }>()
    api.generateAuthUrl.mockReturnValue(replacement.promise)
    await generateURL('grok')
    expect(screen.getByText('admin.accounts.oauth.generating')).toBeVisible()
    await act(async () => {
      if (outcome === 'success') old.resolve({ created: [{ id: 81 }], failed: [] })
      else old.reject(new Error('old SSO request failed'))
    })
    expect(api.created).not.toHaveBeenCalled()
    expect(api.close).not.toHaveBeenCalled()
    expect(api.error).not.toHaveBeenCalled()
    expect(api.success).not.toHaveBeenCalled()
    expect(screen.queryByText('old SSO request failed')).toBeNull()
    expect(screen.getByText('admin.accounts.oauth.generating')).toBeVisible()
    await act(async () => { replacement.resolve({ session_id: 'replacement-session', state: 'replacement-state', auth_url: 'https://login.example/replacement' }) })
    expect(screen.queryByText('admin.accounts.oauth.generating')).toBeNull()
    expect(authURL().value).toBe('https://login.example/replacement')
  })

  it.each(['success', 'failure'] as const)('an old account POST %s cannot finish the replacement Grok flow', async outcome => {
    const old = deferred<object>()
    api.accountCreate.mockReturnValue(old.promise)
    openModal()
    await enterFlow('grok')
    await generateURL('grok')
    await enterCallback('grok', 'state-31')
    expect(api.accountCreate).toHaveBeenCalledOnce()
    expect(payload()).toMatchObject({ platform: 'grok', proxy_id: 31, credentials: { access_token: 'current-access' } })
    await changeRoute('grok')
    await generateURL('grok')
    await act(async () => {
      if (outcome === 'success') old.resolve({ id: 81, ...payload() })
      else old.reject(new Error('old account write failed'))
    })
    // An already-issued POST may finish server-side; its UI completion and follow-ups are discarded.
    expect(api.accountCreate).toHaveBeenCalledOnce()
    expect(api.sync).not.toHaveBeenCalled()
    expect(api.created).not.toHaveBeenCalled()
    expect(api.close).not.toHaveBeenCalled()
    expect(api.error).not.toHaveBeenCalled()
    expect(api.success).not.toHaveBeenCalled()
    expect(authURL().value).toContain('state-32')
  })
})

describe('OpenAI device login route and disposal boundaries', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it.each(['start', 'poll'])('ignores a late device %s after returning to change proxy', async stage => {
    const old = deferred<object>()
    if (stage === 'start') api.startDevice.mockReturnValue(old.promise)
    else api.pollDevice.mockReturnValue(old.promise)
    openModal()
    await enterFlow('openai')
    await act(async () => { fireEvent.click(screen.getByDisplayValue('device_code')) })
    await clickText('admin.accounts.oauth.openai.startDeviceCode')
    await changeRoute('openai')
    await generateURL('openai')
    await act(async () => { old.resolve(stage === 'start'
      ? { session_id: 'old-device', user_code: 'OLD-DEVICE-CODE', verification_url: 'https://login.example/device', interval_seconds: 1 }
      : { access_token: 'old-device-token', refresh_token: 'old-device-refresh', expires_at: 1999999999 }) })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(api.accountCreate).not.toHaveBeenCalled()
    expect(screen.queryByText('OLD-DEVICE-CODE')).toBeNull()
    expect(api.created).not.toHaveBeenCalled()
    expect(api.error).not.toHaveBeenCalled()
  })

  it('does not issue another device poll after its modal unmounts during the interval', async () => {
    const view = openModal()
    await enterFlow('openai')
    await act(async () => { fireEvent.click(screen.getByDisplayValue('device_code')) })
    await clickText('admin.accounts.oauth.openai.startDeviceCode')
    expect(api.pollDevice).toHaveBeenCalledOnce()
    view.unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(api.pollDevice).toHaveBeenCalledOnce()
    expect(api.accountCreate).not.toHaveBeenCalled()
  })
})

// Start, poll, callback and account creation each belong to the captured link
// generation. A late result may finish on the server, but cannot populate or
// complete the replacement route's UI, nor expose the old credential.
describe('ZCode link proxy-generation boundaries', () => {
  beforeEach(() => vi.useFakeTimers())
  it('drops a delayed start after proxy replacement and retains the replacement link', async () => {
    const old = deferred<ReturnType<typeof session>>()
    api.start.mockImplementation(body => body.proxy_id === 31 ? old.promise : Promise.resolve(session('replacement')))
    const { rerender, created } = await open()
    rerender(<ZhipuLinkPanel proxyId={32} onCreated={created} />)
    await settle()
    fireEvent.click(screen.getByTestId('zhipu-link-start'))
    await settle()
    await act(async () => { old.resolve(session('old-start')) })
    expect(screen.getByTestId('zhipu-link-open')).toHaveAttribute('href', 'https://bigmodel.example/authorize?state=replacement')
    expect(created).not.toHaveBeenCalled()
    expect(api.create).not.toHaveBeenCalled()
  })

  it('drops a delayed poll after proxy replacement without exposing old credentials', async () => {
    const old = deferred<object>()
    api.poll.mockReturnValue(old.promise)
    const { rerender } = await open()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(api.poll).toHaveBeenCalledExactlyOnceWith('route-31')
    rerender(<ZhipuLinkPanel proxyId={32} />)
    await settle()
    fireEvent.click(screen.getByTestId('zhipu-link-start'))
    await settle()
    await act(async () => { old.resolve({ pending: false, ready }) })
    expect(screen.queryByTestId('zhipu-link-ready')).toBeNull()
    expect(api.create).not.toHaveBeenCalled()
  })

  it('drops a delayed callback and clears its old-route input when a proxy is replaced', async () => {
    const old = deferred<object>()
    api.exchange.mockReturnValue(old.promise)
    const { rerender } = await open()
    fireEvent.click(screen.getByText('admin.accounts.oauth.zhipu.showFallback'))
    fireEvent.change(screen.getByTestId('zhipu-link-callback'), { target: { value: 'https://zcode.example/callback?code=old&state=old' } })
    fireEvent.click(screen.getByText('admin.accounts.oauth.zhipu.fallbackSubmit'))
    await settle()
    rerender(<ZhipuLinkPanel proxyId={32} />)
    await settle()
    fireEvent.click(screen.getByTestId('zhipu-link-start'))
    await settle()
    await act(async () => { old.resolve({ pending: false, ready }) })
    expect(screen.queryByTestId('zhipu-link-ready')).toBeNull()
    expect(screen.queryByTestId('zhipu-link-callback')).toBeNull()
    expect(screen.getByTestId('zhipu-link-open')).toHaveAttribute('href', 'https://bigmodel.example/authorize?state=route-32')
    expect(api.create).not.toHaveBeenCalled()
  })

  it('does not report an old submitted creation as completion of a replacement link', async () => {
    const old = deferred<object>()
    api.poll.mockResolvedValue({ pending: false, ready })
    api.create.mockReturnValue(old.promise)
    const { rerender, created } = await open()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    fireEvent.click(screen.getByTestId('zhipu-link-create'))
    await settle()
    expect(api.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ proxy_id: 31, session_id: 'route-31', access_token: 'old-zcode-token' }))
    rerender(<ZhipuLinkPanel proxyId={32} onCreated={created} />)
    await settle()
    fireEvent.click(screen.getByTestId('zhipu-link-start'))
    await settle()
    await act(async () => { old.resolve({ id: 88 }) })
    expect(created).not.toHaveBeenCalled()
    expect(screen.getByTestId('zhipu-link-open')).toHaveAttribute('href', 'https://bigmodel.example/authorize?state=route-32')
  })
})
