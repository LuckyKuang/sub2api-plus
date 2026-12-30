import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import userEvent from '@testing-library/user-event'
import { BUILTIN_PLATFORM_CATALOG, resetPlatformCatalog, setPlatformCatalog } from '@/constants/platformCatalog'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ModelWhitelistSelector from '../ModelWhitelistSelector'

const api = vi.hoisted(() => ({ sync: vi.fn(), preview: vi.fn(), cn: vi.fn() }))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn(), showInfo: vi.fn(), showWarning: vi.fn() }))
const copy = vi.hoisted(() => vi.fn())
const translate = vi.hoisted(() => (key: string, options?: { from?: string; to?: string; message?: string }) => key === 'admin.accounts.modelMappingConflict' ? `${key}: ${options?.from} → ${options?.to}` : key === 'admin.accounts.syncUpstreamModelsError' ? `${key}: ${options?.message}` : key)
vi.mock('i18next', () => ({ default: { t: translate, resolvedLanguage: 'en', language: 'en' } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: translate }) }))
vi.mock('@/api/admin/accounts', () => ({ default: { ...api, syncUpstreamModels: api.sync, syncUpstreamModelsPreview: api.preview }, accountsAPI: { ...api, syncUpstreamModels: api.sync, syncUpstreamModelsPreview: api.preview } }))
vi.mock('@/api/admin/cnOAuth', () => ({ cnOAuthModels: api.cn }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: object) => unknown) => selector(notices), { getState: () => notices }) }))
vi.mock('@/hooks/useClipboard', () => ({ useClipboard: () => ({ copied: false, copyToClipboard: copy }) }))

const update = vi.fn()
const finished = vi.fn()
const synced = vi.fn()
const selector = (props: Partial<Parameters<typeof ModelWhitelistSelector>[0]> = {}) => <ModelWhitelistSelector modelValue={[]} platform="openai" onUpdateModelValue={update} onUpstreamSyncFinished={finished} onUpstreamSynced={synced} {...props} />
const syncButton = () => screen.getByTestId('sync-upstream-models')
async function sync(user: ReturnType<typeof userEvent.setup>) { await user.click(syncButton()); await act(async () => {}) }
async function open(user: ReturnType<typeof userEvent.setup>) { await user.click(document.querySelector<HTMLElement>('.cursor-pointer')!) }
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }

beforeEach(() => { vi.clearAllMocks(); api.sync.mockResolvedValue({ models: ['gpt-6'], discovery_source: 'upstream' }); api.preview.mockResolvedValue({ models: ['gpt-6'], discovery_source: 'upstream' }); api.cn.mockResolvedValue({ models: ['step-3.7-flash', 'step-future-chat'] }) })
describe('ModelWhitelistSelector', () => {
  it.each([['typesafe', 'jev-latest'], ['antigravity', 'gemini-3.8-flash-high'], ['opencode_go', 'mimo-v2.5']])('offers %s candidates and retains saved custom selections', async (platform, model) => {
    const user = userEvent.setup()
    render(selector({ platform, modelValue: ['saved-private-model'] }))
    await open(user)
    expect(screen.getAllByText('saved-private-model')[0]).toBeVisible()
    await act(async () => { fireEvent.change(screen.getByPlaceholderText('admin.accounts.searchModels'), { target: { value: model } }) })
    const row = screen.getAllByTestId('model-option').find(candidate => candidate.textContent?.includes(model))!
    await user.click(withinRow(row, 'select-model'))
    expect(update).toHaveBeenLastCalledWith(['saved-private-model', model])
    expect(api.preview).not.toHaveBeenCalled()
  })
  it('keeps retired native Gemini suggestions out but preserves saved and Antigravity IDs', async () => {
    const user = userEvent.setup()
    const view = render(selector({ platform: 'gemini', modelValue: ['gemini-2.5-pro', 'private-gemini-model'] }))
    await open(user)
    expect(screen.getByText('gemini-3.8-flash')).toBeVisible()
    expect(screen.queryByText('gemini-2.5-flash')).toBeNull()
    expect(screen.getAllByText('gemini-2.5-pro')[0]).toBeVisible()
    expect(screen.getAllByText('private-gemini-model')[0]).toBeVisible()
    view.unmount()
    render(selector({ platform: 'antigravity' }))
    await open(user)
    expect(screen.getByText('gemini-2.5-flash')).toBeVisible()
  })
  it('fills official Step-Code candidates before credentials exist without discovery', async () => {
    const user = userEvent.setup()
    render(selector({ platform: 'stepfun' }))
    const fill = screen.getByRole('button', { name: 'admin.accounts.fillRelatedModels' })
    await open(user)
    const candidates = ['step-5', 'step-5-preview', 'step-3.7-flash', 'step-3.5-flash-2603', 'step-3.5-flash', 'step-router-v1']
    expect(screen.getAllByTestId('select-model').map(button => button.textContent?.replace(/^S/, ''))).toEqual(candidates)
    await user.click(fill)
    expect(update).toHaveBeenCalledExactlyOnceWith(candidates)
    expect(api.cn).not.toHaveBeenCalled()
    expect(api.preview).not.toHaveBeenCalled()
  })
  it.each(['oauth', 'apikey'] as const)('discovers, deduplicates and researches StepFun %s models', async kind => {
    const user = userEvent.setup()
    const credentials = kind === 'oauth' ? { oauthSessionId: 'ready' } : { syncCredentials: { platform: 'stepfun', type: 'apikey', api_key: 'key' } }
    if (kind === 'apikey') api.preview.mockResolvedValueOnce({ models: ['step-3.7-flash', 'step-future-chat'] })
    const view = render(selector({ platform: 'stepfun', ...credentials }))
    await sync(user)
    await waitFor(() => expect(update).toHaveBeenCalledWith(['step-3.7-flash', 'step-future-chat']))
    view.rerender(selector({ platform: 'stepfun', ...credentials, modelValue: ['step-3.7-flash', 'step-future-chat'] }))
    await open(user)
    expect(screen.getAllByText('step-future-chat')[0]).toBeVisible()
    await act(async () => { fireEvent.change(screen.getByPlaceholderText('admin.accounts.searchModels'), { target: { value: 'future' } }) })
    expect(screen.getAllByTestId('model-option')).toHaveLength(1)
    await user.click(screen.getByTestId('select-model'))
    await waitFor(() => expect(update).toHaveBeenLastCalledWith(['step-3.7-flash']))
    view.rerender(selector({ platform: 'stepfun', ...credentials, modelValue: ['step-3.7-flash'] }))
    await user.click(screen.getByTestId('select-model'))
    await waitFor(() => expect(update).toHaveBeenLastCalledWith(['step-3.7-flash', 'step-future-chat']))
    if (kind === 'oauth') { expect(api.cn).toHaveBeenCalledWith('ready'); expect(api.preview).not.toHaveBeenCalled(); expect(synced).not.toHaveBeenCalled() }
    else { expect(api.preview).toHaveBeenCalledWith(credentials.syncCredentials); expect(api.cn).not.toHaveBeenCalled(); expect(synced).toHaveBeenCalledOnce() }
  })
  it.each(['claude-*', '*', 'gpt-*-mini'])('rejects wildcard %s without clearing input', async model => {
    const user = userEvent.setup()
    render(selector({ modelValue: ['gpt-5'] }))
    const input = screen.getByPlaceholderText('admin.accounts.enterCustomModelName')
    await user.type(input, model)
    await user.click(screen.getByRole('button', { name: 'admin.accounts.addModel' }))
    expect(update).not.toHaveBeenCalled()
    expect(notices.showInfo).toHaveBeenCalledWith('admin.accounts.modelWildcardNotSupported')
    expect(input).toHaveValue(model)
  })
  it('rejects wildcard entries submitted with Enter and accepts a corrected exact model', async () => {
    const user = userEvent.setup()
    render(selector())
    const input = screen.getByPlaceholderText('admin.accounts.enterCustomModelName')
    await user.type(input, ' claude-* ')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(update).not.toHaveBeenCalled()
    expect(notices.showInfo).toHaveBeenCalledWith('admin.accounts.modelWildcardNotSupported')
    expect(input).toHaveValue(' claude-* ')
    await user.clear(input)
    await user.type(input, ' claude-sonnet-4-5 ')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(update).toHaveBeenCalledExactlyOnceWith(['claude-sonnet-4-5'])
    expect(input).toHaveValue('')
  })
  it('accepts trimmed exact models, rejects mapping conflicts and preserves duplicate precedence', async () => {
    const user = userEvent.setup()
    const view = render(selector({ modelMappings: [{ from: 'gpt-latest', to: 'deepseek-chat' }, { from: 'identity', to: 'identity' }] }))
    const input = screen.getByPlaceholderText('admin.accounts.enterCustomModelName')
    await user.type(input, ' gpt-latest ')
    await user.click(screen.getByRole('button', { name: 'admin.accounts.addModel' }))
    expect(update).not.toHaveBeenCalled()
    expect(notices.showInfo).toHaveBeenLastCalledWith(expect.stringContaining('gpt-latest → deepseek-chat'))
    await user.clear(input); await user.type(input, 'identity'); await user.click(screen.getByRole('button', { name: 'admin.accounts.addModel' }))
    expect(update).toHaveBeenLastCalledWith(['identity'])
    view.unmount()
    render(selector({ modelValue: ['identity'], modelMappings: [{ from: 'identity', to: 'other' }] }))
    await user.type(screen.getByPlaceholderText('admin.accounts.enterCustomModelName'), 'identity')
    await user.click(screen.getByRole('button', { name: 'admin.accounts.addModel' }))
    expect(notices.showInfo).toHaveBeenLastCalledWith('admin.accounts.modelExists')
  })
  it('copies model IDs without selecting them', async () => {
    const user = userEvent.setup()
    render(selector())
    await open(user)
    const row = screen.getByText('gpt-5.6-sol').closest('[data-testid="model-option"]')!
    await user.click(withinRow(row, 'copy-model-id'))
    expect(copy).toHaveBeenCalledWith('gpt-5.6-sol')
    expect(update).not.toHaveBeenCalled()
  })
  it('withholds configured fallback IDs and emits completion only for saved-account sync', async () => {
    api.sync.mockResolvedValueOnce({ models: ['composer-2.5'], discovery_source: 'configured_fallback' })
    const user = userEvent.setup()
    render(selector({ platform: 'grok', accountId: 46, modelValue: ['grok-4.7'] }))
    await sync(user)
    await waitFor(() => expect(finished).toHaveBeenCalledOnce())
    expect(notices.showError.mock.calls).toEqual([])
    expect(notices.showWarning).toHaveBeenCalledWith('admin.accounts.grokModelDiagnostics.configuredFallback')
    expect(update).not.toHaveBeenCalled()
    expect(notices.showSuccess).not.toHaveBeenCalled()
  })
  it('keeps metadata-incomplete real catalogs and reports the warning', async () => {
    api.sync.mockResolvedValueOnce({ models: ['grok-4.7'], discovery_source: 'upstream', warnings: [{ code: 'upstream_model_metadata_incomplete' }] })
    const user = userEvent.setup()
    render(selector({ platform: 'grok', accountId: 46, modelValue: ['grok-4'] }))
    await sync(user)
    await waitFor(() => expect(update).toHaveBeenCalledWith(['grok-4', 'grok-4.7']))
    expect(notices.showWarning).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsMetadataIncomplete')
    expect(notices.showSuccess).not.toHaveBeenCalled()
  })
  it('ignores an older account response and does not clear the newer busy state', async () => {
    const first = deferred<{ models: string[]; discovery_source: string }>(); const second = deferred<{ models: string[]; discovery_source: string }>()
    api.sync.mockImplementation((id: number) => id === 1 ? first.promise : second.promise)
    const user = userEvent.setup()
    const view = render(selector({ platform: 'grok', accountId: 1, modelValue: ['a-local'] }))
    await sync(user)
    view.rerender(selector({ platform: 'grok', accountId: 2, modelValue: ['b-local'] }))
    await sync(user)
    await act(async () => first.resolve({ models: ['a-private'], discovery_source: 'upstream' }))
    expect(syncButton()).toBeDisabled()
    expect(update).not.toHaveBeenCalled()
    expect(finished).not.toHaveBeenCalled()
    await act(async () => second.resolve({ models: ['b-catalog'], discovery_source: 'upstream' }))
    expect(update).toHaveBeenCalledExactlyOnceWith(['b-local', 'b-catalog'])
    expect(syncButton()).toBeEnabled()
  })
  it('does not toast or finish an older account sync that fails during a newer sync', async () => {
    const first = deferred<never>(); const second = deferred<never>()
    api.sync.mockImplementation((id: number) => id === 1 ? first.promise : second.promise)
    const user = userEvent.setup()
    const view = render(selector({ platform: 'grok', accountId: 1, modelValue: ['a-local'] }))
    await sync(user)
    view.rerender(selector({ platform: 'grok', accountId: 2, modelValue: ['b-local'] }))
    await sync(user)
    await act(async () => first.reject({ message: 'old account failure' }))
    expect(notices.showError).not.toHaveBeenCalled()
    expect(notices.showSuccess).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(finished).not.toHaveBeenCalled()
    expect(syncButton()).toBeDisabled()
    await act(async () => second.reject({ message: 'current failure' }))
    expect(notices.showError).toHaveBeenCalledOnce()
    expect(notices.showError).toHaveBeenCalledWith(expect.stringContaining('current failure'))
    expect(update).not.toHaveBeenCalled()
    expect(finished).toHaveBeenCalledOnce()
    expect(syncButton()).toBeEnabled()
  })
  it('does not toast after unmount and surfaces current backend sync failures', async () => {
    const pending = deferred<never>(); api.sync.mockReturnValueOnce(pending.promise)
    const user = userEvent.setup()
    const view = render(selector({ platform: 'grok', accountId: 46 }))
    await sync(user); view.unmount()
    await act(async () => pending.reject(new Error('late failure')))
    expect(notices.showError).not.toHaveBeenCalled()
    api.sync.mockRejectedValueOnce({ status: 400, message: 'Vertex API key accounts do not support upstream model listing' })
    render(selector({ platform: 'gemini', accountId: 174 }))
    await sync(user)
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith(expect.stringContaining('Vertex API key accounts')))
  })
})

describe('ModelWhitelistSelector upstream lifecycle parity', () => {
  afterEach(() => resetPlatformCatalog())
  it('preserves saved StepFun whitelist IDs alongside official candidates when editing', async () => {
    const user = userEvent.setup()
    render(selector({ platform: 'stepfun', accountId: 42, modelValue: ['step-private-model'] }))
    await open(user)
    expect(screen.getAllByTestId('select-model').map(button => button.textContent?.replace(/^S/, ''))).toEqual([
      'step-5', 'step-5-preview', 'step-3.7-flash', 'step-3.5-flash-2603', 'step-3.5-flash', 'step-router-v1', 'step-private-model',
    ])
    expect(screen.getAllByText('step-private-model')[0]).toBeVisible()
    expect(api.preview).not.toHaveBeenCalled()
  })

  it('discards a late OAuth catalog after cancellation and keeps the current selection', async () => {
    const pending = deferred<{ models: string[] }>(); api.cn.mockReturnValueOnce(pending.promise)
    const user = userEvent.setup()
    const view = render(selector({ platform: 'stepfun', oauthSessionId: 'old-session', modelValue: ['step-selected'] }))
    await sync(user)
    view.rerender(selector({ platform: 'stepfun', modelValue: ['step-selected'] }))
    await act(async () => pending.resolve({ models: ['step-old-account'] }))
    await open(user)
    expect(update).not.toHaveBeenCalled()
    expect(screen.queryByText('step-old-account')).toBeNull()
    expect(screen.getAllByText('step-selected')[0]).toBeVisible()
    expect(notices.showSuccess).not.toHaveBeenCalled()
  })

  it('drops discovered options when API-key credentials change', async () => {
    api.preview.mockResolvedValueOnce({ models: ['step-first-account'] })
    const user = userEvent.setup()
    const credentials = { platform: 'stepfun', type: 'apikey', api_key: 'first-key' }
    const view = render(selector({ platform: 'stepfun', syncCredentials: credentials }))
    await sync(user); await open(user)
    expect(screen.getAllByText('step-first-account')[0]).toBeVisible()
    view.rerender(selector({ platform: 'stepfun', syncCredentials: { ...credentials, api_key: 'second-key' } }))
    await waitFor(() => expect(screen.queryByText('step-first-account')).toBeNull())
    expect(screen.getByText('step-5')).toBeVisible()
    expect(screen.getByText('step-5-preview')).toBeVisible()
    expect(api.preview).toHaveBeenCalledOnce()
  })

  it.each(['anthropic', 'openai', 'gemini', 'antigravity', 'grok', 'kimi', 'zhipu', 'deepseek', 'minimax', 'opencode_go', 'command_code', 'cline'])('supports upstream sync for %s saved accounts and creation previews', platform => {
    const view = render(selector({ platform, accountId: 46 }))
    expect(syncButton()).toBeVisible()
    view.unmount()
    render(selector({ platform, syncCredentials: { platform, type: 'apikey', api_key: 'test-key' } }))
    expect(syncButton()).toBeVisible()
    expect(api.sync).not.toHaveBeenCalled(); expect(api.preview).not.toHaveBeenCalled()
  })

  it.each(['typesafe', 'unregistered'])('hides upstream sync for unsupported %s saved accounts and creation previews', platform => {
    const view = render(selector({ platform, accountId: 46 }))
    expect(screen.queryByTestId('sync-upstream-models')).toBeNull()
    view.unmount()
    render(selector({ platform, syncCredentials: { platform, type: 'apikey', api_key: 'test-key' } }))
    expect(screen.queryByTestId('sync-upstream-models')).toBeNull()
    expect(api.sync).not.toHaveBeenCalled(); expect(api.preview).not.toHaveBeenCalled()
  })

  it('requires a supported request builder for newly registered platforms', () => {
    const view = render(selector({ platform: 'acme_router', accountId: 46 }))
    const platforms = [...BUILTIN_PLATFORM_CATALOG.platforms, { id: 'acme_router', display_name: 'Acme Router', gateway: 'openai' as const, cn_provider: false }]
    setPlatformCatalog({ ...BUILTIN_PLATFORM_CATALOG, platforms })
    view.rerender(selector({ platform: 'acme_router', accountId: 46 }))
    expect(screen.queryByTestId('sync-upstream-models')).toBeNull()
    setPlatformCatalog({ ...BUILTIN_PLATFORM_CATALOG, platforms: platforms.map(spec => spec.id === 'acme_router' ? { ...spec, multi_protocol: { default_mode: 'default', routing: 'by_inbound', modes: [] } } : spec) })
    view.rerender(selector({ platform: 'acme_router', accountId: 46 }))
    expect(syncButton()).toBeVisible()
    view.unmount()
  })

  it('still allows custom models without a mapping prop', async () => {
    const user = userEvent.setup(); render(selector())
    const input = screen.getByPlaceholderText('admin.accounts.enterCustomModelName')
    await user.type(input, 'custom-model'); await user.click(screen.getByRole('button', { name: 'admin.accounts.addModel' }))
    expect(update).toHaveBeenCalledExactlyOnceWith(['custom-model'])
  })

  it('keeps the existing model selection behavior', async () => {
    const user = userEvent.setup(); render(selector()); await open(user)
    const row = screen.getByText('gpt-5.6-sol').closest('[data-testid="model-option"]')!
    await user.click(withinRow(row, 'select-model'))
    expect(update).toHaveBeenCalledExactlyOnceWith(['gpt-5.6-sol'])
    expect(copy).not.toHaveBeenCalled()
  })

  it('shows success and a partial warning when some capabilities were saved', async () => {
    api.sync.mockResolvedValueOnce({ models: ['gpt-6-astra', 'gpt-image-2'], warnings: [{ code: 'upstream_model_metadata_partial' }] })
    const user = userEvent.setup(); render(selector({ accountId: 46 })); await sync(user)
    await waitFor(() => expect(update).toHaveBeenCalledExactlyOnceWith(['gpt-6-astra', 'gpt-image-2']))
    expect(notices.showSuccess).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsSuccess')
    expect(notices.showWarning).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsMetadataPartial')
  })

  it('reports a successful preview so account creation can persist metadata', async () => {
    api.preview.mockResolvedValueOnce({ models: ['x-preview-f-free'], metadata: { 'x-preview-f-free': { id: 'x-preview-f-free', reasoning: true } } })
    const user = userEvent.setup(); render(selector({ syncCredentials: { platform: 'openai', type: 'apikey', api_key: 'test-key' } })); await sync(user)
    await waitFor(() => expect(synced).toHaveBeenCalledOnce())
    expect(api.preview).toHaveBeenCalledOnce(); expect(api.sync).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledExactlyOnceWith(['x-preview-f-free']); expect(finished).not.toHaveBeenCalled()
  })

  it('ships grok-4.7 in the bundled Grok presets', async () => {
    const user = userEvent.setup(); render(selector({ platform: 'grok' })); await open(user)
    const values = screen.getAllByTestId('select-model').map(button => button.textContent)
    expect(values).toEqual(expect.arrayContaining(['grok-4.7', 'grok-4.7-latest', 'grok-4.7-fast', 'grok-4.7-build-fast']))
  })

  it('keeps appending models when a non-Grok sync omits discovery fields', async () => {
    api.sync.mockResolvedValueOnce({ models: ['gpt-6'] })
    const user = userEvent.setup(); render(selector({ accountId: 46 })); await sync(user)
    await waitFor(() => expect(update).toHaveBeenCalledExactlyOnceWith(['gpt-6']))
    expect(notices.showSuccess).toHaveBeenCalledWith('admin.accounts.syncUpstreamModelsSuccess')
    expect(finished).toHaveBeenCalledOnce(); expect(synced).not.toHaveBeenCalled()
  })

  it('keeps creation preview on the original upstream-synced event only', async () => {
    api.preview.mockResolvedValueOnce({ models: ['grok-4.7'], discovery_source: 'upstream' })
    const user = userEvent.setup(); render(selector({ platform: 'grok', syncCredentials: { platform: 'grok', type: 'apikey', api_key: 'xai-test' } })); await sync(user)
    await waitFor(() => expect(synced).toHaveBeenCalledOnce())
    expect(api.sync).not.toHaveBeenCalled(); expect(finished).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledExactlyOnceWith(['grok-4.7'])
  })

  it('does not mark a creation preview synced when the catalog is only a configured fallback', async () => {
    api.preview.mockResolvedValueOnce({ models: ['composer-2.5'], discovery_source: 'configured_fallback' })
    const user = userEvent.setup(); render(selector({ platform: 'grok', syncCredentials: { platform: 'grok', type: 'apikey', api_key: 'xai-test' } })); await sync(user)
    await waitFor(() => expect(notices.showWarning).toHaveBeenCalledWith('admin.accounts.grokModelDiagnostics.configuredFallback'))
    expect(update).not.toHaveBeenCalled(); expect(synced).not.toHaveBeenCalled(); expect(finished).not.toHaveBeenCalled()
    expect(notices.showSuccess).not.toHaveBeenCalled()
  })

  it('emits completion when a saved-account sync fails so the last attempt can refresh', async () => {
    api.sync.mockRejectedValueOnce({ status: 502, message: 'upstream unavailable' })
    const user = userEvent.setup(); render(selector({ platform: 'grok', accountId: 46, modelValue: ['grok-4.7'] })); await sync(user)
    await waitFor(() => expect(finished).toHaveBeenCalledOnce())
    expect(update).not.toHaveBeenCalled(); expect(notices.showError).toHaveBeenCalledOnce(); expect(notices.showSuccess).not.toHaveBeenCalled()
  })

  it('shows the upstream sync button for OpenCode Go create-account credentials', () => {
    render(selector({ platform: 'opencode_go', syncCredentials: { platform: 'opencode_go', type: 'apikey', base_url: 'https://opencode.ai/zen/go/v1', api_key: 'sk-test' } }))
    expect(syncButton()).toBeVisible()
  })

  it('can hide only the built-in trigger while retaining its public sync action', async () => {
    api.sync.mockResolvedValueOnce({ models: ['grok-4.7'], discovery_source: 'upstream' })
    const ref = createRef<{ syncUpstreamModels: () => Promise<void> }>()
    render(selector({ ref, platform: 'grok', accountId: 46, showSyncButton: false }))
    expect(screen.queryByTestId('sync-upstream-models')).toBeNull()
    await act(async () => { await ref.current!.syncUpstreamModels() })
    expect(api.sync).toHaveBeenCalledExactlyOnceWith(46)
    expect(update).toHaveBeenCalledExactlyOnceWith(['grok-4.7']); expect(finished).toHaveBeenCalledOnce()
  })

  it('still withholds configured fallback ids when the built-in trigger is hidden', async () => {
    api.sync.mockResolvedValueOnce({ models: ['composer-2.5'], discovery_source: 'configured_fallback' })
    const ref = createRef<{ syncUpstreamModels: () => Promise<void> }>()
    render(selector({ ref, platform: 'grok', accountId: 46, modelValue: ['grok-4.7'], showSyncButton: false }))
    await act(async () => { await ref.current!.syncUpstreamModels() })
    expect(screen.queryByTestId('sync-upstream-models')).toBeNull()
    expect(update).not.toHaveBeenCalled(); expect(finished).toHaveBeenCalledOnce()
    expect(notices.showWarning).toHaveBeenCalledWith('admin.accounts.grokModelDiagnostics.configuredFallback')
    expect(notices.showSuccess).not.toHaveBeenCalled()
  })
})
function withinRow(row: Element, testid: string) { const found = row.querySelector<HTMLElement>(`[data-testid="${testid}"]`); if (!found) throw new Error(`Missing ${testid}`); return found }
