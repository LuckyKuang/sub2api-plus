import { vi } from 'vitest'
const mocks = vi.hoisted(() => ({
  update: vi.fn(), get: vi.fn(), sync: vi.fn(), risk: vi.fn(),
  cliGet: vi.fn(), cliUpdate: vi.fn(), runtime: vi.fn(),
  eligibilityGet: vi.fn(), eligibilityUpdate: vi.fn(),
  error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn(),
  webSearch: vi.fn(), tlsList: vi.fn(),
}))

import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach } from 'vitest'
import type { Account } from '@/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>

vi.mock('@/lib/compatServices', async importOriginal => ({ ...await importOriginal<typeof import('@/lib/compatServices')>(), useAppStore: () => ({ showError: mocks.error, showSuccess: mocks.success, showWarning: mocks.warning, showInfo: mocks.info }), useAuthStore: () => ({ isSimpleMode: false }) }))
vi.mock('@/stores/app', () => { const state = () => ({ showError: mocks.error, showSuccess: mocks.success, showWarning: mocks.warning, showInfo: mocks.info }); return { useAppStore: Object.assign(state, { getState: state }) } })
vi.mock('@/stores/auth', () => { const state = () => ({ isSimpleMode: false }); return { useAuthStore: Object.assign(state, { getState: state }) } })
vi.mock('@/api/admin', () => ({ adminAPI: {
  accounts: { update: mocks.update, getById: mocks.get, syncUpstreamModels: mocks.sync, checkMixedChannelRisk: mocks.risk,
    getGrokMediaEligibility: mocks.eligibilityGet, updateGrokMediaEligibility: mocks.eligibilityUpdate },
  settings: { getWebSearchEmulationConfig: mocks.webSearch, getSettings: vi.fn().mockResolvedValue({}) },
  tlsFingerprintProfiles: { list: mocks.tlsList },
} }))
vi.mock('@/api/admin/accounts', () => ({ default: { syncUpstreamModels: mocks.sync, syncUpstreamModelsPreview: vi.fn() }, accountsAPI: { syncUpstreamModels: mocks.sync, syncUpstreamModelsPreview: vi.fn() }, getAntigravityDefaultModelMapping: vi.fn() }))
vi.mock('@/api/admin/codexCli', () => ({ getCodexCLIAccount: mocks.cliGet, updateCodexCLIAccount: mocks.cliUpdate }))
vi.mock('@/api/admin/codexCliRuntime', () => ({ getCodexCLIRuntime: mocks.runtime }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/components/account/OutboundIdentityEditor', () => ({ default: () => null }))
vi.mock('@/components/account/CNOAuthPanel', () => ({ default: () => null }))
vi.mock('@/components/account/QuotaLimitCard', () => ({ default: () => <div data-testid="quota-limit-card" /> }))
vi.mock('@/components/common/overlay', () => ({
  Dialog: ({ open, children, footer }: any) => open ? <div>{children}{footer}</div> : null,
  ConfirmDialog: () => null,
}))
vi.mock('@/components/common/Icon', () => ({ Icon: () => null }))
vi.mock('@/components/common/HelpTooltip', () => ({ HelpTooltip: () => null }))
vi.mock('@/components/common/ProxySelector', () => ({ default: ({ modelValue, onUpdateModelValue }: any) => <input aria-label="proxy" value={modelValue ?? ''} onChange={e => onUpdateModelValue(e.target.value ? Number(e.target.value) : null)} /> }))
vi.mock('@/components/common/GroupSelector', () => ({ GroupSelector: ({ value, groups, onChange }: any) => <div data-tour="account-form-groups">{groups.map((g: any) => <label key={g.id}>{g.name}<input type="checkbox" value={g.id} checked={value.includes(g.id)} onChange={e => onChange(e.target.checked ? [...value, g.id] : value.filter((v: number) => v !== g.id))} /></label>)}</div>, default: () => null }))
vi.mock('@/components/common/DateTimePicker', () => ({ DateTimePicker: ({ value, onChange }: any) => <input aria-label="expiry" data-testid="expiry" type="datetime-local" value={value ?? ''} onChange={e => onChange(e.target.value)} /> }))
vi.mock('@/components/common/Select', () => ({ Select: ({ value, options, onChange, onUpdateModelValue, ...props }: any) => <select {...props} value={value ?? ''} onChange={e => { const raw = e.target.value; const next = options.find((o: any) => String(o.value) === raw)?.value ?? raw; onChange?.(next); onUpdateModelValue?.(next) }}>{options.map((o: any) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}</select> }))
vi.mock('@/components/account/ModelWhitelistSelector', () => ({ default: forwardRef(function Selector({ modelValue, modelMappings, onUpdateModelValue, onUpstreamSyncFinished, upstreamModels, showSyncButton }: any, ref: any) {
  const syncingRef = useRef(false)
  const activeRef = useRef(true)
  useEffect(() => () => { activeRef.current = false }, [])
  const latest = useRef({ modelValue, onUpdateModelValue, onUpstreamSyncFinished })
  latest.current = { modelValue, onUpdateModelValue, onUpstreamSyncFinished }
  useImperativeHandle(ref, () => ({ get isSyncingUpstream() { return syncingRef.current }, syncUpstreamModels: async () => {
    syncingRef.current = true
    try {
      const result = await mocks.sync(5)
      if (!activeRef.current) return
      const current = latest.current
      if (result.discovery_source !== 'configured_fallback') current.onUpdateModelValue([...new Set([...current.modelValue, ...result.models])])
      if (result.discovery_source === 'configured_fallback') mocks.warning('admin.accounts.grokModelDiagnostics.configuredFallback')
      else if (result.warnings?.some((w: any) => w.code === 'upstream_model_metadata_incomplete')) mocks.warning('admin.accounts.syncUpstreamModelsMetadataIncomplete')
      else {
        if (result.warnings?.some((w: any) => w.code === 'upstream_model_metadata_partial')) mocks.warning('admin.accounts.syncUpstreamModelsMetadataPartial')
        mocks.success('synced')
      }
    } catch { if (activeRef.current) mocks.error('sync failed') } finally {
      if (activeRef.current) { syncingRef.current = false; latest.current.onUpstreamSyncFinished?.() }
    }
  } }), [])
  return <div data-testid="model-whitelist-selector" data-values={JSON.stringify(modelValue)} data-mappings={JSON.stringify(modelMappings)} data-upstream={JSON.stringify(upstreamModels)}>
    <button type="button" data-testid="rewrite-to-snapshot" onClick={() => onUpdateModelValue(['gpt-5.2-2025-12-11'])}>rewrite</button>
    <button type="button" data-testid="clear-whitelist" onClick={() => onUpdateModelValue([])}>clear</button>
    <button type="button" data-testid="fill-whitelist" onClick={() => onUpdateModelValue([...new Set([...modelValue, ...(upstreamModels ?? []), 'grok-4.7'])])}>fill</button>
    <input data-testid="custom-model" placeholder="admin.accounts.enterCustomModelName" />
    <button type="button" data-testid="add-custom-model" onClick={e => { const input = e.currentTarget.parentElement!.querySelector<HTMLInputElement>('[data-testid="custom-model"]')!; if (input.value) onUpdateModelValue([...modelValue, input.value]) }}>add</button>
    <button type="button" data-testid="emit-upstream-sync-finished" onClick={() => onUpstreamSyncFinished?.()}>finished</button>
    {showSyncButton ? <button type="button" data-testid="sync-upstream-models" onClick={() => (ref as any)?.current?.syncUpstreamModels?.()}>sync</button> : null}
  </div>
}) }))
vi.mock('@/components/account/HeaderOverrideEditor', () => ({ default: ({ rows, onUpdateRows }: any) => <div data-testid="header-overrides"><button type="button" onClick={() => onUpdateRows(rows.filter((r: any) => !['x-xai-token-auth', 'x-openai-actor-authorization', 'x-stainless-package-version'].includes(r.name.toLowerCase())))}>remove blocked</button></div> }))
vi.mock('@/components/account/OpenCodeGoProtocolRulesEditor', () => ({ default: () => null }))
vi.mock('@/components/account/StepFunUsageSettings', () => ({ default: () => null }))
vi.mock('@/components/account/OllamaCloudUsageSettings', () => ({ default: () => null }))
vi.mock('@/components/account/GrokBaseUrlPresets', () => ({ default: ({ onSelect }: any) => <div>{['https://cli-chat-proxy.grok.com/v1', 'https://api.x.ai/v1'].map((url, i) => <button key={url} type="button" data-testid="grok-base-url-preset" onClick={() => onSelect(url, i)}>{url}</button>)}</div> }))
vi.mock('@/components/account/CnBaseUrlPresets', () => ({ default: () => null }))
vi.mock('@/components/account/UpstreamRequestIdHeaderField', () => ({ default: ({ modelValue, onUpdateModelValue }: any) => <input data-testid="upstream-request-id-header" value={modelValue} onChange={e => onUpdateModelValue(e.target.value)} /> }))

import { EditAccountModalView, useEditAccountModalController } from '../EditAccountModal'
import i18next from 'i18next'

let latestController: any = null
function EditModalHarness(props: any) {
  if (!props.account) return null
  return <EditModalHarnessContent {...props} />
}
function EditModalHarnessContent(props: any) {
  const controller = useEditAccountModalController(props)
  latestController = controller
  return <EditAccountModalView props={props} controller={controller} />
}
export function controller() { return latestController }

let currentAccount: Account | null = null
beforeEach(() => {
  currentAccount = null
  latestController = null
  vi.clearAllMocks()
  vi.spyOn(i18next, 't').mockImplementation(((key: string) => key) as any)
  mocks.risk.mockResolvedValue({ has_risk: false })
  mocks.webSearch.mockResolvedValue({ enabled: true, providers: ['anthropic', 'openai'] })
  mocks.tlsList.mockResolvedValue([])
  mocks.get.mockImplementation(async id => currentAccount?.id === id ? currentAccount : account({ id }))
  mocks.sync.mockResolvedValue({ models: [], discovery_source: 'upstream' })
  mocks.update.mockImplementation(async (id, payload) => ({ ...account({ id }), ...payload }))
  mocks.cliGet.mockResolvedValue({ enabled: false, config_toml: 'sandbox_mode = "danger-full-access"\napproval_policy = "never"\n', auth: { auth_mode: 'chatgpt', tokens: { account_id: 'team-a' } }, auth_status: {}, expected_owner: 'c'.repeat(64), oauth_credential_owner: 'c'.repeat(64) })
  mocks.cliUpdate.mockImplementation(async (_id, payload) => ({ ...(await mocks.cliGet()), ...payload }))
  mocks.runtime.mockResolvedValue({ execution_available: true, bridge_enabled: true })
  mocks.eligibilityGet.mockResolvedValue({ account_id: 5, mode: 'auto', eligible: false, reason: 'billing_inconclusive' })
  mocks.eligibilityUpdate.mockImplementation(async (_id, mode) => ({ account_id: 5, mode, eligible: mode === 'enabled', reason: 'override' }))
})

export function account(overrides: Partial<Account> = {}): Account {
  const value = { id: 1, name: 'Account', notes: '', platform: 'openai', type: 'apikey', parent_account_id: null,
    credentials: { api_key: 'sk-test', base_url: 'https://api.openai.com' }, extra: {}, proxy_id: null,
    concurrency: 1, priority: 1, rate_multiplier: 1, status: 'active', group_ids: [], expires_at: null,
    auto_pause_on_expired: false, ...overrides } as Account
  if (['oauth', 'setup-token'].includes(value.type) && value.parent_account_id == null) value.oauth_credential_owner ||= 'c'.repeat(64)
  return value
}
export const oauthAccount = () => account({ type: 'oauth', credentials: { access_token: 'token' } })
export const owner = 'c'.repeat(64)
export const cliView = () => ({ enabled: false, config_toml: 'sandbox_mode = "danger-full-access"\napproval_policy = "never"\n', auth: { auth_mode: 'chatgpt', tokens: { account_id: 'team-a' } }, auth_status: { has_access_token: true, has_refresh_token: true }, expected_owner: owner, oauth_credential_owner: owner })
export function deferred<T>() { let resolve!: (v: T) => void; let reject!: (v: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }
export function modal(value: Account = account(), groups: any[] = [], onUpdated?: (...args: any[]) => void) {
  currentAccount = value
  return render(<EditModalHarness show account={value} proxies={[]} groups={groups} onClose={vi.fn()} onUpdated={onUpdated} />, { wrapper })
}
export async function rerenderModal(view: ReturnType<typeof modal>, value: Account, show = true) {
  currentAccount = value
  await act(async () => { view.rerender(<EditModalHarness show={show} account={value} proxies={[]} groups={[]} onClose={vi.fn()} />); await new Promise(resolve => setTimeout(resolve, 0)) })
}
export async function submit() { await act(async () => { fireEvent.submit(document.getElementById('edit-account-form')!); await new Promise(resolve => setTimeout(resolve, 0)) }) }
export async function savedPayload() { await vi.waitFor(() => expect(mocks.update).toHaveBeenCalled()); return mocks.update.mock.calls.at(-1)![1] }
export function testId(id: string) { return screen.queryByTestId(id) as HTMLElement }
export async function click(element: HTMLElement) { await act(async () => { fireEvent.click(element); await new Promise(resolve => setTimeout(resolve, 0)) }) }
export async function toggleCheckbox(element: HTMLInputElement) { await act(async () => { fireEvent.click(element); await new Promise(resolve => setTimeout(resolve, 0)) }) }
export async function ready(id: string) { await vi.waitFor(() => expect(testId(id)).not.toBeNull()); return testId(id) }
export async function readySync() { const button = await ready('grok-diagnostics-sync'); await vi.waitFor(() => expect(button).not.toBeDisabled()); return button }
export function change(element: HTMLElement, value: string) { fireEvent.change(element, { target: { value } }) }
export function text(value: string) { return screen.getByText(value) }
export function queryText(value: string) { return screen.queryByText(value) }
export function queryTestId(value: string) { return screen.queryByTestId(value) }
export { vi, mocks }
