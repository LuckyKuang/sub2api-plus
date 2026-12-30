import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { apiClient } from '@/api/client'
import type { Account, Proxy } from '@/types'
import ProxiesPage from '@/features/admin/ProxiesPage'
import EditAccountModal from '@/components/account/EditAccountModal'

const messages = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }))
const appStoreMock = vi.hoisted(() => {
  const state = { showError: messages.error, showSuccess: messages.success, showInfo: messages.info }
  return { state }
})
vi.mock('@/stores/app', () => ({
  useAppStore: Object.assign(
    (selector?: (state: typeof appStoreMock.state) => unknown) => selector ? selector(appStoreMock.state) : appStoreMock.state,
    { getState: () => appStoreMock.state },
  ),
}))
vi.mock('@/lib/compatServices', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/compatServices')>(),
  useAppStore: () => ({ showError: messages.error, showSuccess: messages.success, showInfo: messages.info }),
  useAuthStore: () => ({ isSimpleMode: true }),
}))
vi.mock('i18next', () => ({ default: { t: (key: string, params?: { count?: number }) => key === 'admin.proxies.batchQualityDone' ? `${key}:${JSON.stringify(params)}` : key === 'admin.groups.accountsCount' ? `${key}:${params?.count}` : key, resolvedLanguage: 'en', language: 'en', exists: () => false, getResource: () => undefined, on: vi.fn(), off: vi.fn() } }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, params?: object) => key === 'admin.proxies.batchQualityDone'
      ? `${key}:${JSON.stringify(params)}`
      : key === 'admin.groups.accountsCount' ? `${key}:${(params as { count?: number } | undefined)?.count}` : key,
    i18n: { language: 'en' },
  }),
}))
vi.mock('@/components/account/OutboundIdentityEditor', () => ({ default: () => null }))
vi.mock('@/components/common/DateTimePicker', () => ({ DateTimePicker: () => null }))
vi.mock('@/components/account/HeaderOverrideEditor', () => ({ default: () => null }))

const platforms = ['openai', 'grok', 'deepseek', 'kimi', 'minimax', 'stepfun', 'zhipu'] as const
type Call = { method: string; url: string; body: Record<string, unknown> }
type Probe = { success: boolean; message: string; latency_ms?: number; country?: string }
const originalAdapter = apiClient.defaults.adapter
let proxies: Proxy[]
let account: Account
let calls: Call[]
let nextProxy: number
let probe: () => Promise<Probe>
let quality: () => Promise<object>
let visibleProxyIDs: number[] | undefined

function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) }
function reply(config: InternalAxiosRequestConfig, data: unknown) {
  return { config, status: 200, statusText: 'OK', headers: {}, data: { code: 0, data } }
}

// Real admin adapters, Axios serialization and response interception form the
// service boundary. The stateful backend fixture enforces the in-use delete rule.
const adapter: AxiosAdapter = async config => {
  const method = config.method || 'get'
  const url = config.url || ''
  const body = typeof config.data === 'string' ? JSON.parse(config.data) : (config.data || {})
  calls.push({ method, url, body: clone(body) })
  const enriched = () => proxies.map(p => ({ ...p, account_count: account?.proxy_id === p.id ? 1 : 0 }))
  if (method === 'get' && url === '/admin/proxies') return reply(config, { items: config.params?.page_size === 200 || !visibleProxyIDs ? enriched() : enriched().filter(p => visibleProxyIDs!.includes(p.id)), total: proxies.length, pages: 1 })
  if (method === 'get' && url === '/admin/proxies/all') return reply(config, enriched())
  if (method === 'post' && url === '/admin/proxies') {
    const created = { ...body, id: nextProxy++, status: 'active' } as Proxy
    proxies.push(created)
    return reply(config, clone(created))
  }
  const proxyID = Number(url.match(/^\/admin\/proxies\/(\d+)(?:\/(?:test|quality-check))?$/)?.[1])
  if (proxyID && method === 'put') {
    const index = proxies.findIndex(p => p.id === proxyID)
    proxies[index] = { ...proxies[index], ...body } as Proxy
    return reply(config, clone(proxies[index]))
  }
  if (proxyID && method === 'delete') {
    if (account.proxy_id === proxyID) throw new Error('test contract: bound proxy must not be deleted')
    proxies = proxies.filter(p => p.id !== proxyID)
    return reply(config, { message: 'deleted' })
  }
  if (proxyID && method === 'post' && url.endsWith('/test')) return reply(config, await probe())
  if (proxyID && method === 'post' && url.endsWith('/quality-check')) return reply(config, await quality())
  if (method === 'get' && url === `/admin/accounts/${account.id}`) return reply(config, clone(account))
  if (method === 'put' && url === `/admin/accounts/${account.id}`) {
    account = { ...account, ...body, proxy_id: body.proxy_id === 0 ? null : body.proxy_id } as Account
    return reply(config, clone(account))
  }
  if (method === 'get' && url === `/admin/accounts/${account.id}/codex-cli`) return reply(config, { enabled: false })
  if (method === 'get' && url === '/admin/settings/codex-cli') return reply(config, { execution_available: false, bridge_enabled: false })
  if (method === 'get' && url === '/admin/settings/web-search-emulation') return reply(config, { enabled: false, providers: [] })
  if (method === 'get' && url === '/admin/settings') return reply(config, {})
  if (method === 'get' && url === `/admin/accounts/${account.id}/grok-media-eligibility`) return reply(config, { mode: 'auto', eligible: true })
  if (method === 'get' && url === '/admin/tls-fingerprint-profiles') return reply(config, [])
  throw new Error(`Unexpected API request: ${method} ${url}`)
}

beforeEach(() => {
  vi.clearAllMocks()
  proxies = []
  calls = []
  nextProxy = 31
  visibleProxyIDs = undefined
  probe = async () => ({ success: true, message: 'working', latency_ms: 23, country: 'NL' })
  quality = async () => ({ score: 100, grade: 'A', summary: 'current', challenge_count: 0, failed_count: 0, warn_count: 0, items: [] })
  apiClient.defaults.adapter = adapter
})
afterEach(async () => {
  cleanup()
  // compatRuntime defers scope disposal to a macrotask.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  apiClient.defaults.adapter = originalAdapter
})

async function settle() {
  await act(async () => { await Promise.resolve() })
}
async function click(element: Element) {
  await act(async () => { fireEvent.click(element) })
}
async function change(element: Element, value: string) {
  await act(async () => { fireEvent.change(element, { target: { value } }) })
}
async function openPage() {
  const view = render(<ProxiesPage />)
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'admin.proxies.createProxy' })[0]!).toBeEnabled())
  await settle()
  return view
}
function row(id = 31) {
  const result = screen.queryByText(new RegExp(`^Route ${id}$|^Business route$|^Replacement route$`))
  const element = result?.closest('tr')
  expect(element, `proxy row ${id}`).toBeDefined()
  return element as HTMLElement
}
async function refresh() {
  await click(screen.getByTitle('common.refresh'))
  await settle()
}
async function createProxy(name = 'Business route', host = 'initial.proxy.example') {
  await click(screen.getAllByRole('button', { name: 'admin.proxies.createProxy' })[0]!)
  const form = document.getElementById('create-proxy-form')!
  await change(form.querySelector('input[placeholder="admin.proxies.enterProxyName"]')!, name)
  await change(form.querySelector('input[placeholder="admin.proxies.form.hostPlaceholder"]')!, host)
  await act(async () => { fireEvent.submit(form) })
  await waitFor(() => expect(screen.getByText(name)).toBeVisible())
}
async function editProxy(previousHost: string, nextHost: string) {
  await click(within(row()).getByRole('button', { name: 'common.edit' }))
  const form = document.getElementById('edit-proxy-form')!
  const host = Array.from(form.querySelectorAll('input')).find(input => (input as HTMLInputElement).value === previousHost)!
  expect(host).toBeDefined()
  await change(host, nextHost)
  await act(async () => { fireEvent.submit(form) })
  await waitFor(() => expect(proxies[0]?.host).toBe(nextHost))
}
async function menuItem(text: string) {
  await click(within(row()).getByRole('button', { name: 'common.more' }))
  await click(await screen.findByRole('menuitem', { name: text }))
}
async function bindProxy(id: number | null) {
  messages.error.mockClear()
  const updated = vi.fn()
  const closed = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const view = render(<QueryClientProvider client={client}><EditAccountModal show account={clone(account)} proxies={clone(proxies)} groups={[]} onUpdated={updated} onClose={closed} /></QueryClientProvider>)
  const selector = document.querySelector('[data-proxy-selector]')!
  expect(selector).not.toBeNull()
  await click(selector.querySelector('.select-trigger')!)
  const option = Array.from(selector.querySelectorAll('.select-option')).find(candidate => id === null
    ? candidate.textContent?.includes('admin.accounts.noProxy')
    : candidate.textContent?.includes(proxies.find(p => p.id === id)!.name))!
  expect(option).toBeDefined()
  await click(option)
  await act(async () => { fireEvent.submit(document.getElementById('edit-account-form')!) })
  await waitFor(() => expect(updated).toHaveBeenCalledOnce())
  expect(messages.error.mock.calls).toEqual([])
  expect(closed).toHaveBeenCalledOnce()
  expect(account.proxy_id).toBe(id)
  const update = calls.filter(call => call.url === `/admin/accounts/${account.id}` && call.method === 'put').at(-1)!
  expect(update.body.proxy_id).toBe(id ?? 0)
  const secret = account.type === 'oauth' ? 'access_token' : 'api_key'
  if (account.type === 'apikey') expect(update.body.credentials).toMatchObject({ api_key: `private-${account.platform}` })
  expect(account.credentials[secret]).toBe(`private-${account.platform}`)
  expect(account.name).toBe(`Business ${account.platform}`)
  view.unmount()
}

// Proxy management is platform-independent. Repairing a route retains its saved
// binding; deleting a bound route is forbidden; unbinding sends the zero sentinel;
// neither repairs nor replacement binding may recreate accounts or lose secrets.
describe('seven-provider proxy management business chain', () => {
  it.each(platforms.flatMap(platform => ['apikey', 'oauth'].map(type => ({ platform, type }))))('$platform $type creates, binds, edits, repairs and deletes through actual API adapters', async ({ platform, type }) => {
    account = {
      id: 71, name: `Business ${platform}`, platform, type,
      credentials: {
        [type === 'oauth' ? 'access_token' : 'api_key']: `private-${platform}`,
        base_url: 'https://upstream.example/v1',
        ...(platform === 'stepfun' && type === 'oauth' ? {
          oauth_provider: 'stepfun', oauth_region: 'cn', account_mode: 'coding',
          api_protocol: 'chat_completions', base_url: 'https://api.stepfun.com/step_plan/v1',
        } : {}),
      },
      extra: {}, proxy_id: null, status: 'active', concurrency: 1, priority: 1,
      oauth_credential_owner: type === 'oauth' ? `owner-${platform}` : undefined,
      rate_multiplier: 1, group_ids: [], expires_at: null, auto_pause_on_expired: false,
    } as Account
    await openPage()
    await createProxy()
    await waitFor(() => expect(within(row()).getByText('initial.proxy.example:8080')).toBeVisible())
    expect(calls.find(call => call.method === 'post' && call.url === '/admin/proxies')!.body).toMatchObject({
      name: 'Business route', host: 'initial.proxy.example', port: 8080, protocol: 'http', fallback_mode: 'none',
    })
    await bindProxy(31)
    await refresh()
    await waitFor(() => expect(within(row()).getByText('admin.groups.accountsCount:1')).toBeVisible())
    await menuItem('common.delete')
    expect(messages.error).toHaveBeenLastCalledWith('admin.proxies.deleteBlockedInUse')
    expect(calls.filter(call => call.method === 'delete')).toHaveLength(0)

    await editProxy('initial.proxy.example', 'offline.proxy.example')
    expect(account.proxy_id).toBe(31)
    probe = async () => ({ success: false, message: 'proxy refused connection' })
    await click(within(row()).getByRole('button', { name: 'admin.proxies.testConnection' }))
    await waitFor(() => expect(within(row()).getByText('admin.proxies.latencyFailed')).toBeVisible())
    expect(messages.error).toHaveBeenLastCalledWith('proxy refused connection')
    expect(account.proxy_id).toBe(31)

    // A probe issued before repair cannot certify the replacement endpoint.
    let finishOld!: (result: Probe) => void
    probe = () => new Promise(resolve => { finishOld = resolve })
    await click(within(row()).getByRole('button', { name: 'admin.proxies.testConnection' }))
    await settle()
    await editProxy('offline.proxy.example', 'repaired.proxy.example')
    await act(async () => { finishOld({ success: true, message: 'old route', country: 'STALE', latency_ms: 99 }) })
    await settle()
    expect(within(row()).getByText('repaired.proxy.example:8080')).toBeVisible()
    expect(row().textContent).not.toContain('STALE')
    expect(messages.success).not.toHaveBeenCalledWith('admin.proxies.proxyWorkingWithLatency')

    probe = async () => ({ success: true, message: 'repaired', country: 'NL', latency_ms: 23 })
    await click(within(row()).getByRole('button', { name: 'admin.proxies.testConnection' }))
    await waitFor(() => expect(within(row()).getByText('NL')).toBeVisible())
    expect(within(row()).getByText('23ms')).toBeVisible()
    expect(account.proxy_id).toBe(31)
    await bindProxy(null)
    await refresh()
    await waitFor(() => expect(within(row()).getByText('admin.groups.accountsCount:0')).toBeVisible())
    await menuItem('common.delete')
    const dialog = await screen.findByRole('dialog', { name: 'admin.proxies.deleteProxy' })
    await click(within(dialog).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(proxies).toEqual([]))
    expect(screen.queryByText('repaired.proxy.example:8080')).toBeNull()
    expect(calls.filter(call => call.method === 'delete').map(call => call.url)).toEqual(['/admin/proxies/31'])

    await createProxy('Replacement route', 'replacement.proxy.example')
    await bindProxy(32)
    expect(proxies).toHaveLength(1)
    expect(account.id).toBe(71)
    expect(account.credentials[type === 'oauth' ? 'access_token' : 'api_key']).toBe(`private-${platform}`)
  })
})

describe('proxy quality observations after an in-flight route edit', () => {
  it.each(['single', 'batch'])('%s quality results cannot certify a repaired endpoint', async mode => {
    account = { id: 71, proxy_id: null } as Account
    await openPage()
    await createProxy()
    let finishOld!: (result: object) => void
    quality = () => new Promise(resolve => { finishOld = resolve })
    await click(mode === 'single'
      ? await (async () => {
        await click(within(row()).getByRole('button', { name: 'common.more' }))
        return screen.findByRole('menuitem', { name: 'admin.proxies.qualityCheck' })
      })()
      : screen.getByRole('button', { name: 'admin.proxies.batchQualityCheck' }))
    await settle()
    await editProxy('initial.proxy.example', 'repaired.proxy.example')
    await act(async () => { finishOld({
      score: 100, grade: 'A', summary: 'STALE QUALITY', challenge_count: 0,
      failed_count: 0, warn_count: 0, items: [{ target: 'base_connectivity', status: 'pass' }],
      country: 'STALE COUNTRY', base_latency_ms: 99,
    }) })
    await settle()
    expect(row().textContent).not.toContain('STALE')
    expect(screen.queryByRole('dialog', { name: 'admin.proxies.qualityReportTitle' })).toBeNull()
    expect(messages.success).not.toHaveBeenCalledWith('admin.proxies.qualityCheckDone')
    if (mode === 'batch') expect(messages.success).toHaveBeenCalledWith('admin.proxies.batchQualityDone:{"count":1,"healthy":0,"warn":0,"challenge":0,"failed":0}')
  })
})

it('batch connectivity tests still reach proxies outside the displayed page', async () => {
  account = { id: 71, proxy_id: null } as Account
  proxies = [31, 32].map(id => ({ id, name: `Route ${id}`, protocol: 'http', host: `proxy${id}.example`, port: 8080, status: 'active' }) as Proxy)
  visibleProxyIDs = [31]
  await openPage()
  expect(screen.queryByText('Route 32')).toBeNull()
  await click(screen.getAllByRole('button', { name: 'admin.proxies.testConnection' })[0]!)
  await waitFor(() => expect(calls.filter(call => call.url.endsWith('/test')).map(call => call.url)).toEqual(['/admin/proxies/31/test', '/admin/proxies/32/test']))
})
