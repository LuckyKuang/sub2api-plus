import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { apiClient } from '@/api/client'
import type { Account } from '@/types'
import ReAuthAccountModal from '@/components/admin/account/ReAuthAccountModal'
import EditAccountModal from '@/components/account/EditAccountModal'
import { AccountActionMenu } from '@/components/admin/account/AccountActionMenu'

const notice = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('@/stores/app', () => { const state = () => ({ showSuccess: notice.success, showError: notice.error, showInfo: vi.fn() }); return { useAppStore: Object.assign(state, { getState: state }) } })
vi.mock('@/lib/compatServices', async importOriginal => ({ ...await importOriginal<typeof import('@/lib/compatServices')>(), useAppStore: () => ({ showSuccess: notice.success, showError: notice.error, showInfo: vi.fn() }), useAuthStore: () => ({ isSimpleMode: true }) }))
vi.mock('@/stores/auth', () => { const state = () => ({ isSimpleMode: true }); return { useAuthStore: Object.assign(state, { getState: state }) } })
vi.mock('i18next', () => ({ default: { t: (key: string) => key, exists: () => true, getResource: () => undefined } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))

const providers = ['deepseek', 'kimi', 'minimax', 'stepfun'] as const
const hosts = ['menu reauthorization', 'account editor'] as const
type Provider = typeof providers[number]
type Host = typeof hosts[number]
type Call = { url: string; body: Record<string, unknown> }
const originalAdapter = apiClient.defaults.adapter
let calls: Call[]
let complete: (body: Record<string, unknown>) => Promise<Record<string, unknown>>
let reload: (id: number) => Promise<Account>
let current: Account
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}
function account(platform: Provider | 'zhipu', id = 81, proxy = 31): Account {
  return { id, platform, type: 'oauth', name: `Native account ${id}`, proxy_id: proxy,
    credentials: { oauth_provider: platform, oauth_region: platform === 'deepseek' ? 'cn' : 'global', account_mode: platform === 'deepseek' ? 'payg' : 'coding', api_protocol: platform === 'stepfun' ? 'chat_completions' : 'anthropic' },
    credentials_status: { has_access_token: true }, oauth_credential_owner: (id === 81 && proxy === 31 ? 'a' : 'b').repeat(64),
    proxy: { id: proxy, name: `Route ${proxy}`, protocol: 'http', host: 'proxy.example', port: 8080, status: 'active', updated_at: '2026-10-25T10:00:00Z' },
    status: 'active', schedulable: true, concurrency: 1, priority: 1, rate_multiplier: 1, group_ids: [], extra: {}, auto_pause_on_expired: false,
  } as Account
}
function session(id: number, status = 'ready') {
  return { session_id: `native-${id}`, status, expires_at: new Date(Date.now() + 60000).toISOString(), interval_seconds: 2,
    authorize_url: 'https://official.example/native-login', account_id: status === 'completed' ? id : undefined }
}
function reply(config: InternalAxiosRequestConfig, data: unknown) {
  return { config, status: 200, statusText: 'OK', headers: {}, data: { code: 0, data } }
}
const adapter: AxiosAdapter = async config => {
  const url = config.url || ''
  const body = typeof config.data === 'string' ? JSON.parse(config.data) : (config.data || {})
  calls.push({ url, body })
  if (url.match(/^\/admin\/cn\/oauth\/(deepseek|kimi|minimax|stepfun)\/start$/)) return reply(config, session(Number(body.account_id)))
  if (url.match(/^\/admin\/cn\/oauth\/(deepseek|kimi|minimax|stepfun)\/complete$/)) return reply(config, await complete(body))
  if (url.endsWith('/cancel')) return reply(config, session(81, 'cancelled'))
  const accountID = Number(url.match(/^\/admin\/accounts\/(\d+)$/)?.[1])
  if (accountID && config.method === 'get') return reply(config, await reload(accountID))
  if (config.method === 'get' && url.endsWith('/tls-fingerprint-profiles')) return reply(config, [])
  if (config.method === 'get' && url === '/admin/settings/web-search-emulation') return reply(config, { enabled: false, providers: [] })
  if (config.method === 'get' && url === '/admin/settings') return reply(config, {})
  throw new Error(`Unexpected native reauthorization request: ${config.method} ${url}`)
}
beforeEach(() => {
  vi.clearAllMocks()
  calls = []
  complete = async () => session(current.id, 'completed')
  reload = async id => ({ ...current, id })
  apiClient.defaults.adapter = adapter
})
afterEach(async () => {
  apiClient.defaults.adapter = originalAdapter
  cleanup()
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
})
function button(key: string) {
  const found = screen.getAllByRole('button').filter(item => item.textContent === key)
  expect(found, key).toHaveLength(1)
  return found[0]!
}
async function open(host: Host, provider: Provider) {
  current = account(provider)
  const reauthorized = vi.fn()
  const updated = vi.fn()
  const close = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  if (host === 'account editor') {
    const element = (value: Account | null, show = true) => <QueryClientProvider client={client}>
      <EditAccountModal show={show} account={value} groups={[]} proxies={[]} onUpdated={updated} onClose={close} />
    </QueryClientProvider>
    const view = render(element(current))
    await settle()
    return { ...view, reauthorized, updated, close, element }
  }
  const menu = render(<AccountActionMenu show account={current} anchorRect={new DOMRect(100, 100, 24, 24)} onClose={vi.fn()}
    onTest={vi.fn()} onStats={vi.fn()} onSchedule={vi.fn()} onUsageAlert={vi.fn()} onDuplicate={vi.fn()} onReauth={reauthorized}
    onRefreshToken={vi.fn()} onRecoverState={vi.fn()} onResetQuota={vi.fn()} onSetPrivacy={vi.fn()} onCreateSparkShadow={vi.fn()} />)
  fireEvent.click(button('admin.accounts.reAuthorize'))
  expect(reauthorized).toHaveBeenCalledExactlyOnceWith(current)
  menu.unmount()
  reauthorized.mockClear()
  const element = (value: Account | null, show = true) => <QueryClientProvider client={client}>
    <ReAuthAccountModal show={show} account={value} onReauthorized={reauthorized} onClose={close} />
  </QueryClientProvider>
  const view = render(element(current))
  await settle()
  return { ...view, reauthorized, updated, close, element }
}
async function settle() {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
}
async function begin(view: ReturnType<typeof open>, provider: Provider) {
  expect(screen.getByTestId('cn-oauth-panel')).toBeVisible()
  expect(within(screen.getByTestId('cn-oauth-panel')).queryAllByRole('alert')).toHaveLength(0)
  expect(screen.queryByRole('button', { name: 'admin.accounts.oauth.generateAuthUrl' })).toBeNull()
  const startURL = `/admin/cn/oauth/${provider}/start`
  const previousStarts = calls.filter(call => call.url === startURL).length
  expect(button('admin.accounts.oauth.domestic.reauthorize')).toBeEnabled()
  fireEvent.click(button('admin.accounts.oauth.domestic.reauthorize'))
  await vi.waitFor(() => {
    const starts = calls.filter(call => call.url === startURL)
    expect(starts).toHaveLength(previousStarts + 1)
    expect(starts.at(-1)?.body).toMatchObject({ account_id: current.id, region: provider === 'deepseek' ? 'cn' : 'global' })
    expect(button('admin.accounts.oauth.domestic.save')).toBeEnabled()
    expect(within(screen.getByTestId('cn-oauth-panel')).queryByRole('alert')).toBeNull()
  })
  expect(calls.some(call => call.url.includes('/admin/accounts/generate-auth-url') || call.url.includes('exchange-code'))).toBe(false)
}
async function replace(view: ReturnType<typeof open>, next: Account) {
  await act(async () => { view.rerender(view.element(next)) })
  await settle()
}
function reloadCalls() { return calls.filter(call => /^\/admin\/accounts\/\d+$/.test(call.url)) }

// Native existing-account authorization is its own service and write. The ready
// session, initiating owner and replacement generation are observable through
// the real panel, adapter requests, reloaded account and modal events.
describe('native existing-account reauthorization management entrypoints', () => {
  it.each(([['menu reauthorization', 'kimi'], ['account editor', 'stepfun']] as const).flatMap(([host, provider]) => ['observation', 'proxy metadata'].map(metadata => [host, provider, metadata] as const)))('%s %s preserves ready native authorization during a same-owner %s refresh', async (host, provider, metadata) => {
    const view = await open(host, provider)
    await begin(view, provider)
    const owner = current.oauth_credential_owner
    current = metadata === 'observation'
      ? { ...current, updated_at: '2026-10-25T10:05:00Z', extra: { quota_fetched_at: 1999999999 } }
      : { ...current, proxy: { ...current.proxy!, name: 'Renamed saved route', updated_at: '2026-10-25T10:05:00Z' } }
    expect(current.oauth_credential_owner).toBe(owner)
    await replace(view, current)
    expect(calls.filter(call => call.url.endsWith('/cancel'))).toEqual([])
    expect(button('admin.accounts.oauth.domestic.save')).toBeEnabled()
    expect(within(screen.getByTestId('cn-oauth-panel')).queryAllByRole('alert')).toHaveLength(0)
    fireEvent.click(button('admin.accounts.oauth.domestic.save'))
    await settle()
    expect(view[host === 'account editor' ? 'updated' : 'reauthorized']).toHaveBeenCalledOnce()
    expect(notice.success).toHaveBeenCalledOnce()
    expect(notice.error).not.toHaveBeenCalled()
  })

  it.each(hosts.flatMap(host => providers.map(provider => [host, provider] as const)))('%s %s renews the saved owner through its native authorization service', async (host, provider) => {
    const view = await open(host, provider)
    await begin(view, provider)
    fireEvent.click(button('admin.accounts.oauth.domestic.save'))
    await vi.waitFor(() => expect(view[host === 'account editor' ? 'updated' : 'reauthorized']).toHaveBeenCalledOnce())
    expect(calls.filter(call => call.url.endsWith('/complete'))).toEqual([{ url: `/admin/cn/oauth/${provider}/complete`, body: { session_id: 'native-81' } }])
    expect(reloadCalls()).toHaveLength(1)
    expect(reloadCalls()[0]!.url).toBe('/admin/accounts/81')
    expect(view[host === 'account editor' ? 'updated' : 'reauthorized']).toHaveBeenCalledExactlyOnceWith({ ...current, id: 81 })
    expect(view.close).toHaveBeenCalledOnce()
    expect(notice.success).toHaveBeenCalledOnce()
    expect(notice.error).not.toHaveBeenCalled()
  })

  it.each(hosts.flatMap(host => providers.flatMap(provider => ['another account', 'same account route', 'close and reopen', ...((host === 'menu reauthorization' && provider === 'kimi') || (host === 'account editor' && provider === 'stepfun') ? ['redacted credential owner', 'same proxy endpoint'] : [])].flatMap(boundary =>
    ['complete', 'reload'].flatMap(stage => ['success', 'failure'].map(outcome => [host, provider, boundary, stage, outcome] as const))))))('%s %s discards old %s %s %s without finishing the replacement', async (host, provider, boundary, stage, outcome) => {
    const old = deferred<Record<string, unknown>>()
    const view = await open(host, provider)
    const previous = current
    await begin(view, provider)
    if (stage === 'complete') complete = () => old.promise
    else reload = () => old.promise as Promise<Account>
    fireEvent.click(button('admin.accounts.oauth.domestic.save'))
    await settle()
    expect(reloadCalls()).toHaveLength(stage === 'reload' ? 1 : 0)
    current = account(provider, boundary === 'another account' ? 82 : 81, 32)
    if (boundary === 'redacted credential owner') {
      Object.assign(current, account(provider, 81, 31), { oauth_credential_owner: 'c'.repeat(64) })
      expect({ ...current, oauth_credential_owner: previous.oauth_credential_owner }).toEqual(previous)
    } else if (boundary === 'same proxy endpoint') {
      Object.assign(current, account(provider, 81, 31), { oauth_credential_owner: 'c'.repeat(64), proxy: { ...account(provider).proxy, host: 'repaired.example', updated_at: '2026-10-25T10:01:00Z' } })
    }
    if (boundary === 'close and reopen') {
      await act(async () => { view.rerender(view.element(null, false)) })
      await act(async () => { view.rerender(view.element(current)) })
    } else await replace(view, current)
    await settle()
    await begin(view, provider)
    const pending = deferred<Record<string, unknown>>()
    complete = () => pending.promise
    reload = async id => ({ ...current, id })
    fireEvent.click(button('admin.accounts.oauth.domestic.save'))
    await settle()
    if (outcome === 'success') old.resolve(stage === 'complete' ? session(81, 'completed') : account(provider))
    else old.reject(new Error('discarded native reauthorization failed'))
    await settle()
    expect(reloadCalls()).toHaveLength(stage === 'reload' ? 1 : 0)
    expect(view.updated).not.toHaveBeenCalled()
    expect(view.reauthorized).not.toHaveBeenCalled()
    expect(view.close).not.toHaveBeenCalled()
    expect(notice.success).not.toHaveBeenCalled()
    expect(notice.error).not.toHaveBeenCalled()
    expect(within(screen.getByTestId('cn-oauth-panel')).queryByText('admin.accounts.oauth.domestic.failed')).toBeNull()
    await act(async () => { pending.resolve(session(current.id, 'completed')) })
    await vi.waitFor(() => expect(view[host === 'account editor' ? 'updated' : 'reauthorized']).toHaveBeenCalledOnce())
    expect(reloadCalls().at(-1)!.url).toBe(`/admin/accounts/${current.id}`)
    expect(view.close).toHaveBeenCalledOnce()
    expect(notice.success).toHaveBeenCalledOnce()
    expect(notice.error).not.toHaveBeenCalled()
  })

  it('does not offer unsupported ZCode in-place UI relinking or send a Claude login', () => {
    render(<AccountActionMenu show account={account('zhipu')} anchorRect={new DOMRect(100, 100, 24, 24)} onClose={vi.fn()}
      onTest={vi.fn()} onStats={vi.fn()} onSchedule={vi.fn()} onUsageAlert={vi.fn()} onDuplicate={vi.fn()} onReauth={vi.fn()}
      onRefreshToken={vi.fn()} onRecoverState={vi.fn()} onResetQuota={vi.fn()} onSetPrivacy={vi.fn()} onCreateSparkShadow={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'admin.accounts.reAuthorize' })).toBeNull()
    expect(calls).toEqual([])
  })

  it.each(['deepseek', 'zhipu'] as const)('%s does not offer an unpublished business-login refresh operation', provider => {
    render(<AccountActionMenu show account={account(provider)} anchorRect={new DOMRect(100, 100, 24, 24)} onClose={vi.fn()}
      onTest={vi.fn()} onStats={vi.fn()} onSchedule={vi.fn()} onUsageAlert={vi.fn()} onDuplicate={vi.fn()} onReauth={vi.fn()}
      onRefreshToken={vi.fn()} onRecoverState={vi.fn()} onResetQuota={vi.fn()} onSetPrivacy={vi.fn()} onCreateSparkShadow={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'admin.accounts.refreshToken' })).toBeNull()
    expect(calls).toEqual([])
  })

  it.each(['kimi', 'minimax', 'stepfun'] as const)('%s retains its supported account-refresh action', provider => {
    const refreshToken = vi.fn()
    render(<AccountActionMenu show account={account(provider)} anchorRect={new DOMRect(100, 100, 24, 24)} onClose={vi.fn()}
      onTest={vi.fn()} onStats={vi.fn()} onSchedule={vi.fn()} onUsageAlert={vi.fn()} onDuplicate={vi.fn()} onReauth={vi.fn()}
      onRefreshToken={refreshToken} onRecoverState={vi.fn()} onResetQuota={vi.fn()} onSetPrivacy={vi.fn()} onCreateSparkShadow={vi.fn()} />)
    fireEvent.click(button('admin.accounts.refreshToken'))
    expect(refreshToken).toHaveBeenCalledExactlyOnceWith(account(provider))
    expect(calls).toEqual([])
  })
})
