import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { apiClient } from '@/api/client'
import ReAuthAccountModal from '@/components/admin/account/ReAuthAccountModal'
import { useAppStore } from '@/stores/app'
import type { Account } from '@/types'

const notices = { success: vi.fn(), error: vi.fn() }
vi.mock('i18next', () => ({ default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en' } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))

const entries = ['openai exchange', 'openai RT', 'grok exchange', 'grok RT', 'grok SSO'] as const
type Entry = typeof entries[number]
type Call = { url: string; body: Record<string, unknown> }
type Operation = () => Promise<Record<string, unknown>>
const originalAdapter = apiClient.defaults.adapter
let calls: Call[]
let grant: Operation
let apply: (id: number, body: Record<string, unknown>) => Promise<Record<string, unknown>>
let deviceStart: Operation
let devicePoll: Operation
function deferred() {
  let resolve!: (value: Record<string, unknown>) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<Record<string, unknown>>((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}
function token(value: string) { return { access_token: value, refresh_token: `${value}-refresh`, expires_at: 1999999999 } }
function account(entry: Entry, id = 81, proxy = 31): Account {
  return { id, name: `Account ${id}`, platform: entry.startsWith('openai') ? 'openai' : 'grok', type: 'oauth',
    credentials: {}, credentials_status: { has_access_token: true, has_refresh_token: true },
    oauth_credential_owner: (id === 81 && proxy === 31 ? 'a' : 'b').repeat(64), extra: { quota_limit: 100 },
    proxy: { id: proxy, name: `Route ${proxy}`, protocol: 'http', host: 'proxy.example', port: 8080, status: 'active', updated_at: '2026-10-25T10:00:00Z' },
    proxy_id: proxy, status: 'active', schedulable: true, concurrency: 1, priority: 1, group_ids: [] } as unknown as Account
}
function reply(config: InternalAxiosRequestConfig, data: unknown) {
  return { config, status: 200, statusText: 'OK', headers: {}, data: { code: 0, data } }
}
const adapter: AxiosAdapter = async config => {
  const url = config.url || ''
  const body = typeof config.data === 'string' ? JSON.parse(config.data) : (config.data || {})
  calls.push({ url, body })
  if (url.endsWith('/generate-auth-url') || url.endsWith('/oauth/auth-url')) {
    return reply(config, { session_id: `route-${body.proxy_id}`, state: `state-${body.proxy_id}`, auth_url: `https://login.example/authorize?state=state-${body.proxy_id}` })
  }
  if (url.endsWith('/exchange-code') || url.endsWith('/refresh-token') || url.endsWith('/sso-token')) return reply(config, await grant())
  if (url.endsWith('/device-code/start')) return reply(config, await deviceStart())
  if (url.endsWith('/device-code/poll')) return reply(config, await devicePoll())
  const owner = Number(url.match(/^\/admin\/accounts\/(\d+)\/apply-oauth-credentials$/)?.[1])
  if (owner) return reply(config, await apply(owner, body))
  throw new Error(`Unexpected reauthorization request: ${config.method} ${url}`)
}
beforeEach(() => {
  vi.resetAllMocks()
  calls = []
  grant = async () => token('current-grant')
  apply = async (id, body) => ({ ...account('grok RT', id), ...body })
  deviceStart = async () => ({ session_id: 'device-session', user_code: 'CURRENT-CODE', verification_url: 'https://login.example/device', interval_seconds: 1 })
  devicePoll = async () => token('device-grant')
  useAppStore.setState({ showSuccess: notices.success, showError: notices.error, showInfo: vi.fn() })
  apiClient.defaults.adapter = adapter
})
afterEach(() => { apiClient.defaults.adapter = originalAdapter })

function open(value = account('openai RT')) {
  const reauthorized = vi.fn()
  const close = vi.fn()
  const view = render(<ReAuthAccountModal show account={value} onReauthorized={reauthorized} onClose={close} />)
  return { ...view, reauthorized, close }
}
function rerender(view: ReturnType<typeof open>, value: Account | null, show = true) {
  view.rerender(<ReAuthAccountModal show={show} account={value} onReauthorized={view.reauthorized} onClose={view.close} />)
}
async function settle() {
  await act(async () => {
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0)
    else await new Promise(resolve => setTimeout(resolve, 0))
  })
}
function button(key: string) { return screen.getByRole('button', { name: key }) }
async function start(view: ReturnType<typeof open>, entry: Entry, proxy = 31) {
  await settle()
  const provider = entry.split(' ')[0]
  if (entry.endsWith('exchange')) {
    fireEvent.click(screen.getByDisplayValue('manual'))
    fireEvent.click(button(`admin.accounts.oauth.${provider}.generateAuthUrl`))
    await settle()
    fireEvent.input(document.querySelector('textarea')!, { target: { value: `http://localhost/callback?code=one-use&state=state-${proxy}` } })
    await waitFor(() => expect(document.querySelector('textarea')).toHaveValue('one-use'))
    await waitFor(() => expect(button('admin.accounts.oauth.completeAuth')).toBeEnabled())
    fireEvent.click(button('admin.accounts.oauth.completeAuth'))
  } else {
    const sso = entry.endsWith('SSO')
    fireEvent.click(screen.getByDisplayValue(sso ? 'sso_cookie' : 'refresh_token'))
    await settle()
    const textarea = document.querySelector('textarea')!
    fireEvent.input(textarea, { target: { value: sso ? 'ephemeral-sso' : 'input-refresh' } })
    fireEvent.click(button(`admin.accounts.oauth.${provider}.${sso ? 'convertSSOAndCreate' : 'validateAndCreate'}`))
  }
  await settle()
}
async function replace(view: ReturnType<typeof open>, entry: Entry, boundary: string) {
  const next = boundary === 'another account' ? account(entry, 82, 32) : account(entry, 81, 32)
  if (boundary === 'redacted credential owner') {
    Object.assign(next, account(entry, 81, 31), { oauth_credential_owner: 'c'.repeat(64) })
    expect({ ...next, oauth_credential_owner: account(entry).oauth_credential_owner }).toEqual(account(entry))
  } else if (boundary === 'same proxy endpoint') {
    Object.assign(next, account(entry, 81, 31), { oauth_credential_owner: 'c'.repeat(64), proxy: { ...account(entry).proxy, host: 'repaired.example', updated_at: '2026-10-25T10:01:00Z' } })
  }
  if (boundary === 'close and reopen') {
    fireEvent.click(button('common.cancel'))
    rerender(view, null, false)
    rerender(view, next)
  } else rerender(view, next)
  await settle()
  return next
}
function writes() { return calls.filter(call => call.url.endsWith('/apply-oauth-credentials')) }
function expectIdleReplacement() {
  expect(document.querySelector('.animate-spin')).not.toBeInTheDocument()
  expect(screen.queryByDisplayValue(/^https:\/\/login\.example\/authorize/)).not.toBeInTheDocument()
  expect(screen.queryByText('discarded authorization failed')).not.toBeInTheDocument()
}
function expectLoadingReplacement(entry: Entry) {
  if (entry.endsWith('exchange')) {
    expect(calls.filter(call => call.url.endsWith('/exchange-code')).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('button', { name: /admin\.accounts\.oauth\.(verifying|completeAuth)/ })).toBeDisabled()
  } else {
    expect(calls.filter(call => call.url.endsWith(entry.endsWith('SSO') ? '/sso-token' : '/refresh-token')).length).toBeGreaterThanOrEqual(1)
    const key = entry.endsWith('SSO') ? 'admin.accounts.oauth.grok.convertingSSO' : `admin.accounts.oauth.${entry.split(' ')[0]}.validating`
    expect(button(key)).toBeDisabled()
  }
}

// Existing-account reauthorization is an independent write entrypoint. Its
// owner includes the modal generation, account, saved credentials and route.
// Requests already sent can finish; they cannot authorize a replacement owner
// or publish completion/error/loading changes into its visible flow.
describe('existing-account reauthorization owner boundaries', () => {
  it.each((['openai RT', 'grok SSO'] as const).flatMap(entry => ['usage metadata', 'proxy name and timestamp'].map(metadata => [entry, metadata] as const)))('%s keeps its active login when a fresh redacted DTO changes only %s', async (entry, metadata) => {
    const pending = deferred()
    grant = () => pending.promise
    const previous = account(entry)
    const view = open(previous)
    await start(view, entry)
    const next = metadata === 'usage metadata'
      ? { ...previous, updated_at: '2026-10-25T10:05:00Z', extra: { ...previous.extra, quota_fetched_at: 1999999999 } }
      : { ...previous, proxy: { ...previous.proxy!, name: 'Renamed saved route', updated_at: '2026-10-25T10:05:00Z' } }
    expect(next.oauth_credential_owner).toBe(previous.oauth_credential_owner)
    rerender(view, next)
    expectLoadingReplacement(entry)
    pending.resolve(token('same-owner-grant'))
    await settle()
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ url: '/admin/accounts/81/apply-oauth-credentials', body: { expected_owner: 'a'.repeat(64), credentials: { access_token: 'same-owner-grant' } } })
    expect(view.reauthorized).toHaveBeenCalledOnce()
    expect(notices.success).toHaveBeenCalledOnce()
    expect(notices.error).not.toHaveBeenCalled()
  })

  it('selects Grok refresh-token reauthorization from the real redacted credential-status DTO', async () => {
    open(account('grok RT'))
    await settle()
    expect(screen.getByDisplayValue('refresh_token')).toBeChecked()
    expect(calls).toEqual([])
  })

  it.each(entries)('%s applies the current grant only to its initiating account', async entry => {
    const view = open(account(entry))
    await start(view, entry)
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ url: '/admin/accounts/81/apply-oauth-credentials', body: { expected_owner: 'a'.repeat(64), type: 'oauth', credentials: { access_token: 'current-grant' } } })
    expect(writes()[0]!.body.credentials).not.toHaveProperty('sso_token')
    expect(writes()[0]!.body.credentials).not.toHaveProperty('password')
    expect(view.reauthorized).toHaveBeenCalledOnce()
    expect(view.close).toHaveBeenCalledOnce()
    expect(notices.success).toHaveBeenCalledOnce()
    expect(notices.error).not.toHaveBeenCalled()
  })

  it.each(entries.flatMap(entry => ['another account', 'same account route', 'close and reopen', ...(entry === 'openai RT' || entry === 'grok SSO' ? ['redacted credential owner', 'same proxy endpoint'] : [])].flatMap(boundary =>
    ['grant', 'apply'].flatMap(stage => ['success', 'failure'].map(outcome => [entry, boundary, stage, outcome] as const)))))('%s discards old %s %s %s and the replacement can finish', async (entry, boundary, stage, outcome) => {
      const old = deferred()
      const current = deferred()
      if (stage === 'grant') grant = () => old.promise
      else apply = () => old.promise
      const view = open(account(entry))
      await start(view, entry)
      expect(writes()).toHaveLength(stage === 'apply' ? 1 : 0)
      const next = await replace(view, entry, boundary)
      const initialCloseCount = view.close.mock.calls.length
      expectIdleReplacement()
      grant = () => current.promise
      apply = async (id, body) => ({ ...account(entry, id, 32), ...body })
      await start(view, entry, next.proxy_id!)
      expectLoadingReplacement(entry)
      notices.success.mockClear()
      notices.error.mockClear()
      if (outcome === 'success') old.resolve(stage === 'grant' ? token('OLD-GRANT') : { ...account(entry), credentials: token('OLD-GRANT') })
      else old.reject(new Error('discarded authorization failed'))
      await settle()
      expect(writes()).toHaveLength(stage === 'apply' ? 1 : 0)
      expect(view.reauthorized).not.toHaveBeenCalled()
      expect(view.close).toHaveBeenCalledTimes(initialCloseCount)
      expect(notices.success).not.toHaveBeenCalled()
      expect(notices.error).not.toHaveBeenCalled()
      expectLoadingReplacement(entry)
      current.resolve(token('replacement-grant'))
      await settle()
      expect(writes()).toHaveLength(stage === 'apply' ? 2 : 1)
      expect(writes().at(-1)).toMatchObject({ url: `/admin/accounts/${next.id}/apply-oauth-credentials`, body: { expected_owner: next.oauth_credential_owner, credentials: { access_token: 'replacement-grant' } } })
      expect(view.reauthorized).toHaveBeenCalledOnce()
      expect(view.close).toHaveBeenCalledTimes(initialCloseCount + 1)
      expect(notices.success).toHaveBeenCalledOnce()
      expect(notices.error).not.toHaveBeenCalled()
    })
})

describe('OpenAI device existing-account reauthorization boundaries', () => {
  beforeEach(() => vi.useFakeTimers())
  async function startDevice() {
    await settle()
    fireEvent.click(screen.getByDisplayValue('manual'))
    fireEvent.click(screen.getByDisplayValue('device_code'))
    await settle()
    fireEvent.click(button('admin.accounts.oauth.openai.startDeviceCode'))
    await settle()
  }
  function deviceCode() { return screen.getByDisplayValue('CURRENT-CODE') }

  it('applies the current device grant only to its initiating account', async () => {
    const view = open(account('openai RT'))
    await startDevice()
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ url: '/admin/accounts/81/apply-oauth-credentials', body: { expected_owner: 'a'.repeat(64), credentials: { access_token: 'device-grant' } } })
    expect(view.reauthorized).toHaveBeenCalledOnce()
    expect(view.close).toHaveBeenCalledOnce()
    expect(notices.success).toHaveBeenCalledOnce()
    expect(notices.error).not.toHaveBeenCalled()
  })

  it.each(['another account', 'same account route', 'close and reopen', 'unmount'].flatMap(boundary =>
    ['start', 'poll', 'apply'].flatMap(stage => ['success', 'failure'].map(outcome => [boundary, stage, outcome] as const))))('discards old %s %s %s and the replacement device flow can finish', async (boundary, stage, outcome) => {
      const old = deferred()
      if (stage === 'start') deviceStart = () => old.promise
      else if (stage === 'poll') devicePoll = () => old.promise
      else apply = () => old.promise
      const previous = open(account('openai RT'))
      await startDevice()
      expect(writes()).toHaveLength(stage === 'apply' ? 1 : 0)
      let view = previous
      let next = account('openai RT', 81, 32)
      if (boundary === 'unmount') {
        previous.unmount()
        view = open(account('openai RT'))
        rerender(view, next)
      } else next = await replace(previous, 'openai RT', boundary)
      const oldCloseCount = previous.close.mock.calls.length
      const newCloseCount = view.close.mock.calls.length
      expect(button('admin.accounts.oauth.openai.generateAuthUrl')).toBeEnabled()
      expect(screen.queryByDisplayValue('CURRENT-CODE')).not.toBeInTheDocument()
      expect(screen.queryByText('admin.accounts.oauth.openai.deviceCodePolling')).not.toBeInTheDocument()
      const current = deferred()
      deviceStart = async () => ({ session_id: 'new-device-session', user_code: 'CURRENT-CODE', verification_url: 'https://login.example/new-device', interval_seconds: 1 })
      devicePoll = () => current.promise
      apply = async (id, body) => ({ ...account('openai RT', id, 32), ...body })
      await startDevice()
      expect(deviceCode()).toBeInTheDocument()
      expect(screen.getByText('admin.accounts.oauth.openai.deviceCodePolling')).toBeInTheDocument()
      notices.success.mockClear()
      notices.error.mockClear()
      if (outcome === 'failure') old.reject(new Error('discarded device operation failed'))
      else old.resolve(stage === 'start'
        ? { session_id: 'old-device-session', user_code: 'OLD-CODE', verification_url: 'https://login.example/old-device', interval_seconds: 1 }
        : stage === 'poll' ? token('OLD-DEVICE-GRANT') : { ...account('openai RT'), credentials: token('OLD-DEVICE-GRANT') })
      await settle()
      expect(writes()).toHaveLength(stage === 'apply' ? 1 : 0)
      expect(previous.reauthorized).not.toHaveBeenCalled()
      expect(previous.close).toHaveBeenCalledTimes(oldCloseCount)
      expect(notices.success).not.toHaveBeenCalled()
      expect(notices.error).not.toHaveBeenCalled()
      expect(deviceCode()).toHaveValue('CURRENT-CODE')
      expect(screen.getByText('admin.accounts.oauth.openai.deviceCodePolling')).toBeInTheDocument()
      expect(screen.queryByText('discarded device operation failed')).not.toBeInTheDocument()
      current.resolve(token('new-device-grant'))
      await settle()
      expect(writes()).toHaveLength(stage === 'apply' ? 2 : 1)
      expect(writes().at(-1)).toMatchObject({ url: `/admin/accounts/${next.id}/apply-oauth-credentials`, body: { expected_owner: next.oauth_credential_owner, credentials: { access_token: 'new-device-grant' } } })
      expect(view.reauthorized).toHaveBeenCalledOnce()
      expect(view.close).toHaveBeenCalledTimes(newCloseCount + 1)
      expect(notices.success).toHaveBeenCalledOnce()
      expect(notices.error).not.toHaveBeenCalled()
    })

  it.each(['another account', 'same account route', 'close and reopen', 'unmount'])('%s stops an old device loop during its polling interval', async boundary => {
    devicePoll = async () => ({ pending: true })
    const view = open(account('openai RT'))
    await startDevice()
    expect(calls.filter(call => call.url.endsWith('/device-code/poll'))).toHaveLength(1)
    if (boundary === 'unmount') view.unmount()
    else await replace(view, 'openai RT', boundary)
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(calls.filter(call => call.url.endsWith('/device-code/poll'))).toHaveLength(1)
    expect(writes()).toEqual([])
    expect(notices.success).not.toHaveBeenCalled()
    expect(notices.error).not.toHaveBeenCalled()
  })
})
