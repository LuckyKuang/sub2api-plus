import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CodexCLIEditor from '../CodexCLIEditor'
import type { Account } from '@/types'
import type { CodexCLIAccountView } from '@/api/admin/codexCli'

const mocks = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn(), runtime: vi.fn() }))
vi.mock('@/api/admin/codexCli', () => ({ getCodexCLIAccount: mocks.get, updateCodexCLIAccount: mocks.update }))
vi.mock('@/api/admin/codexCliRuntime', () => ({ getCodexCLIRuntime: mocks.runtime }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const ownerA = 'a'.repeat(64), ownerB = 'b'.repeat(64)
const config = 'sandbox_mode = "danger-full-access"\napproval_policy = "never"\ncli_auth_credentials_store = "file"\n'
function account(id = 24, overrides: Partial<Account> = {}): Account { return { id, platform: 'openai', type: 'oauth', parent_account_id: null, credentials: {}, oauth_credential_owner: id === 24 ? ownerA : ownerB, ...overrides } as Account }
function view(overrides: Partial<CodexCLIAccountView> = {}): CodexCLIAccountView { return { enabled: false, config_toml: config, auth: { auth_mode: 'chatgpt', tokens: { account_id: 'workspace-a' } }, auth_status: { has_access_token: true, has_refresh_token: true, has_id_token: false }, expected_owner: ownerA, oauth_credential_owner: ownerA, availability: { available: true, code: 'http_bridge_and_tasks', reason: 'HTTP bridge and tasks' }, ...overrides } }
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
function editor(value = account(), active = true) { const ref = createRef<any>(); return { ref, ...render(<CodexCLIEditor ref={ref} account={value} active={active} />) } }
async function loaded() { await waitFor(() => expect(screen.getByTestId('codex-cli-config')).toHaveValue(config)) }
function change(element: HTMLElement, value: string) { fireEvent.change(element, { target: { value } }) }
function choose(name: string, value: string) { fireEvent.click(document.getElementById(`codex-cli-${name}-action-24`)!); fireEvent.click(screen.getByRole('option', { name: `codexCli.account.${value}` })) }
beforeEach(() => { mocks.get.mockReset().mockResolvedValue(view()); mocks.runtime.mockReset().mockResolvedValue({ execution_available: false, bridge_enabled: true }); mocks.update.mockReset().mockResolvedValue(view({ expected_owner: ownerB })) })

describe('Codex CLI account editor', () => {
  it('shows defaults and disables task mode until the pinned runtime is ready', async () => {
    const { ref } = editor(); await loaded()
    expect(screen.getByTestId('codex-cli-access_token-status')).toHaveTextContent('codexCli.account.configured')
    expect(screen.getByTestId('codex-cli-id_token-status')).toHaveTextContent('codexCli.account.notConfigured')
    expect(screen.getByTestId('codex-cli-mode')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByTestId('codex-cli-mode')).toHaveAttribute('aria-checked', 'false')
    expect(document.body).not.toHaveTextContent('/v1/codex-cli/responses')
    expect(document.body).toHaveTextContent('codexCli.account.taskModeHint')
    expect(document.querySelectorAll('select,input[type="password"]')).toHaveLength(0)
    expect(ref.current!.prepareSave()).toBeNull()
    fireEvent.click(screen.getByTestId('codex-cli-mode'))
    expect(screen.getByTestId('codex-cli-mode')).toHaveAttribute('aria-disabled', 'true')
    expect(ref.current!.prepareSave()).toBeNull()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it.each(['off', 'unknown', 'failed'])('hides official CLI controls when global bridge is %s', async state => {
    if (state === 'off') mocks.runtime.mockResolvedValue({ execution_available: true, bridge_enabled: false })
    if (state === 'unknown') mocks.runtime.mockResolvedValue({ execution_available: true })
    if (state === 'failed') mocks.runtime.mockRejectedValue(new Error('never-show-runtime-secret'))
    const { ref } = editor(); await waitFor(() => expect(mocks.runtime).toHaveBeenCalled())
    expect(screen.queryByTestId('codex-cli-editor')).not.toBeInTheDocument()
    expect(ref.current!.prepareSave()).toBeNull()
    expect(document.body).not.toHaveTextContent('never-show-runtime-secret')
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('preserves a custom saved config when global bridging is enabled', async () => {
    const custom = 'sandbox_mode = "read-only"\nmodel = "gpt-6.1-sol"\n'
    mocks.runtime.mockResolvedValue({ execution_available: true, bridge_enabled: true })
    mocks.get.mockResolvedValueOnce(view({ config_toml: custom }))
    const { ref } = editor()
    await waitFor(() => expect(screen.getByTestId('codex-cli-config')).toHaveValue(custom))
    expect(ref.current!.prepareSave()).toBeNull()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('refreshes global permission when reopened and does not save a hidden draft', async () => {
    const { ref, rerender } = editor(); await loaded()
    change(screen.getByTestId('codex-cli-config'), 'sandbox_mode = "read-only"')
    expect(ref.current!.prepareSave()).not.toBeNull()
    rerender(<CodexCLIEditor ref={ref} account={account()} active={false} />)
    await waitFor(() => expect(screen.queryByTestId('codex-cli-editor')).not.toBeInTheDocument())
    expect(ref.current!.prepareSave()).toBeNull()
    mocks.runtime.mockResolvedValueOnce({ execution_available: true, bridge_enabled: false })
    rerender(<CodexCLIEditor ref={ref} account={account()} active />)
    await waitFor(() => expect(mocks.runtime).toHaveBeenCalledTimes(2))
    expect(screen.queryByTestId('codex-cli-editor')).not.toBeInTheDocument()
    expect(ref.current!.prepareSave()).toBeNull()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('allows turning a saved task mode off while its runtime is missing', async () => {
    mocks.get.mockResolvedValue(view({ enabled: true }))
    const { ref } = editor(); await loaded()
    expect(screen.getByTestId('codex-cli-mode')).not.toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(screen.getByTestId('codex-cli-mode'))
    expect(ref.current!.prepareSave()!.payload).toEqual({ expected_owner: ownerA, config_toml: config, enabled: false })
  })

  it.each([{ platform: 'anthropic' }, { type: 'setup-token' }, { parent_account_id: 2 }, { credentials: { auth_mode: 'agentIdentity' } }, { credentials: { auth_mode: 'personalAccessToken' } }, { credentials: { openai_auth_mode: 'personal_access_token' } }])('does not load or render unsupported account %j', async overrides => {
    const { ref } = editor(account(24, overrides)); await act(async () => {})
    expect(screen.queryByTestId('codex-cli-editor')).not.toBeInTheDocument()
    expect(mocks.get).not.toHaveBeenCalled()
    expect(ref.current!.prepareSave()).toBeNull()
  })

  it('edits API-key bridge configuration without exposing OAuth credentials', async () => {
    mocks.runtime.mockResolvedValue({ execution_available: true, bridge_enabled: true })
    mocks.get.mockResolvedValue(view({ auth: { auth_mode: 'apikey', tokens: {} }, oauth_credential_owner: '', availability: { available: true, code: 'http_bridge_only', reason: 'HTTP bridge' } }))
    const { ref } = editor(account(24, { type: 'apikey', credentials: { api_key: 'private-key' } })); await loaded()
    expect(screen.queryByTestId('codex-cli-workspace')).not.toBeInTheDocument()
    expect(screen.queryByTestId('codex-cli-access_token-action')).not.toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('private-key')
    fireEvent.click(screen.getByTestId('codex-cli-mode'))
    const prepared = ref.current!.prepareSave()!
    expect(prepared.payload).toEqual({ expected_owner: ownerA, config_toml: config, enabled: true })
    await act(async () => { await ref.current!.save(prepared) })
    expect(mocks.update).toHaveBeenCalledExactlyOnceWith(24, prepared.payload)
  })

  it.each(['off', 'pending', 'failed'])('does not admit hidden API-key bridge edits while global state is %s', async state => {
    if (state === 'off') mocks.runtime.mockResolvedValue({ execution_available: true, bridge_enabled: false })
    if (state === 'pending') mocks.runtime.mockReturnValue(new Promise(() => {}))
    if (state === 'failed') mocks.runtime.mockRejectedValue(new Error('private-error'))
    const { ref } = editor(account(24, { type: 'apikey' })); await act(async () => {})
    expect(screen.queryByTestId('codex-cli-editor')).not.toBeInTheDocument()
    expect(ref.current!.prepareSave()).toBeNull()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('rejects a prepared API-key update after the credential owner changes', async () => {
    const oldAccount = account(24, { type: 'apikey', oauth_credential_owner: '', credentials: { api_key: 'old-key' } })
    const newAccount = account(24, { type: 'apikey', oauth_credential_owner: '', credentials: { api_key: 'new-key' } })
    const { ref, rerender } = editor(oldAccount); await loaded()
    change(screen.getByTestId('codex-cli-config'), 'sandbox_mode = "read-only"')
    const prepared = ref.current!.prepareSave()!
    rerender(<CodexCLIEditor ref={ref} account={newAccount} />)
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2))
    await act(async () => { await expect(ref.current!.save(prepared)).rejects.toThrow('codexCli.account.ownerChanged') })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('keeps config edits local and includes the original owner when explicitly saved', async () => {
    const { ref } = editor(); await loaded()
    change(screen.getByTestId('codex-cli-config'), 'draft')
    expect(mocks.update).not.toHaveBeenCalled()
    const prepared = ref.current!.prepareSave()!
    expect(prepared.payload).toEqual({ expected_owner: ownerA, config_toml: 'draft' })
    await act(async () => { await ref.current!.save(prepared) })
    expect(mocks.update).toHaveBeenCalledExactlyOnceWith(24, prepared.payload)
    expect(ref.current!.prepareSave()).toBeNull()
  })

  it('sends an empty config unchanged and rejects a new owner on reopen', async () => {
    const { ref, rerender } = editor(); await loaded()
    change(screen.getByTestId('codex-cli-config'), '')
    expect(ref.current!.prepareSave()!.payload).toEqual({ expected_owner: ownerA, config_toml: '' })
    mocks.get.mockResolvedValue(view({ expected_owner: '' }))
    rerender(<CodexCLIEditor ref={ref} account={account()} active={false} />)
    await waitFor(() => expect(screen.queryByTestId('codex-cli-editor')).not.toBeInTheDocument())
    rerender(<CodexCLIEditor ref={ref} account={account()} active />)
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2))
    change(screen.getByTestId('codex-cli-config'), 'draft')
    expect(() => ref.current!.prepareSave()).toThrow('codexCli.account.ownerChanged')
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('separates secret preservation, replacement and explicit clearing', async () => {
    const { ref } = editor(); await loaded()
    choose('access_token', 'replace'); choose('id_token', 'clear')
    change(screen.getByTestId('codex-cli-access_token-value'), 'new-access')
    expect(screen.getByTestId('codex-cli-access_token-value')).toHaveAttribute('type', 'password')
    const prepared = ref.current!.prepareSave()!
    expect(prepared.payload).toEqual({ expected_owner: ownerA, config_toml: config, auth: { auth_mode: 'chatgpt', tokens: { access_token: 'new-access', id_token: null } } })
    expect((prepared.payload as any).auth.tokens).not.toHaveProperty('refresh_token')
    await act(async () => { await ref.current!.save(prepared) })
    expect(mocks.update).toHaveBeenCalledExactlyOnceWith(24, prepared.payload)
    expect(document.querySelector('input[type="password"]')).not.toBeInTheDocument()
  })

  it('drops a replacement when the administrator switches back to Keep', async () => {
    const { ref } = editor(); await loaded()
    choose('refresh_token', 'replace')
    change(screen.getByTestId('codex-cli-refresh_token-value'), 'draft-secret')
    choose('refresh_token', 'keep')
    expect(document.querySelector('input[type="password"]')).not.toBeInTheDocument()
    expect(ref.current!.prepareSave()).toBeNull()
  })

  it('rejects blank replacement before saving', async () => {
    const { ref } = editor(); await loaded(); choose('access_token', 'replace')
    expect(() => ref.current!.prepareSave()).toThrow('codexCli.account.replacementRequired')
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('codexCli.account.replacementRequired'))
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('submits workspace changes without adopting a new owner and hides server details on failure', async () => {
    const { ref } = editor(); await loaded()
    change(screen.getByTestId('codex-cli-workspace'), '   ')
    expect((ref.current!.prepareSave()!.payload as any).auth).toEqual({ auth_mode: 'chatgpt', tokens: { account_id: null } })
    change(screen.getByTestId('codex-cli-workspace'), 'workspace-other')
    mocks.update.mockRejectedValueOnce({ status: 409, message: 'sensitive-server-detail' })
    await act(async () => { await expect(ref.current!.save(ref.current!.prepareSave()!)).rejects.toThrow('codexCli.account.saveFailed') })
    expect(document.body).not.toHaveTextContent('sensitive-server-detail')
    expect((ref.current!.prepareSave()!.payload as any).expected_owner).toBe(ownerA)
    expect(mocks.get).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('codex-cli-workspace')).toHaveValue('workspace-other')
  })

  it('shows a safe load failure, retries, and does not save during either read', async () => {
    mocks.get.mockRejectedValueOnce(new Error('secret=never-show'))
    const { ref } = editor(); await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('codexCli.account.loadFailed'))
    expect(document.body).not.toHaveTextContent('never-show')
    expect(ref.current!.prepareSave()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'codexCli.account.retry' }))
    await loaded()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('discards drafts on cancel and reloads the saved state when reopened', async () => {
    const { ref, rerender } = editor(); await loaded()
    change(screen.getByTestId('codex-cli-config'), 'draft config'); choose('access_token', 'replace')
    change(screen.getByTestId('codex-cli-access_token-value'), 'discard-me')
    rerender(<CodexCLIEditor ref={ref} account={account()} active={false} />)
    await waitFor(() => expect(screen.queryByTestId('codex-cli-editor')).not.toBeInTheDocument())
    expect(ref.current!.prepareSave()).toBeNull()
    rerender(<CodexCLIEditor ref={ref} account={account()} active />)
    await loaded()
    expect(document.querySelector('input[type="password"]')).not.toBeInTheDocument()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it.each(['resolve', 'reject'])('ignores a late %s from a previous account', async outcome => {
    const old = deferred<CodexCLIAccountView>(); mocks.get.mockReturnValueOnce(old.promise)
    const { ref, rerender } = editor()
    const signal = mocks.get.mock.calls[0][1].signal as AbortSignal
    mocks.get.mockResolvedValueOnce(view({ expected_owner: ownerB, config_toml: 'account-b-config' }))
    rerender(<CodexCLIEditor ref={ref} account={account(25)} />)
    await waitFor(() => expect(screen.getByTestId('codex-cli-config')).toHaveValue('account-b-config'))
    expect(signal.aborted).toBe(true)
    await act(async () => { if (outcome === 'resolve') old.resolve(view({ config_toml: 'account-a-stale' })); else old.reject(new Error('account-a-secret')) })
    expect(screen.getByTestId('codex-cli-config')).toHaveValue('account-b-config')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('account-a-secret')
  })

  it('revokes a prepared save when authorization changes under the same account ID', async () => {
    const { ref, rerender } = editor(); await loaded(); change(screen.getByTestId('codex-cli-config'), 'draft')
    const prepared = ref.current!.prepareSave()!
    rerender(<CodexCLIEditor ref={ref} account={account(24, { oauth_credential_owner: ownerB })} />)
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2))
    await act(async () => { await expect(ref.current!.save(prepared)).rejects.toThrow('codexCli.account.ownerChanged') })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('does not replace another account with a late save result', async () => {
    const pending = deferred<CodexCLIAccountView>(); const { ref, rerender } = editor(); await loaded()
    change(screen.getByTestId('codex-cli-config'), 'a-draft')
    mocks.update.mockReturnValueOnce(pending.promise)
    let saving!: Promise<unknown>; act(() => { saving = ref.current!.save(ref.current!.prepareSave()!) })
    mocks.get.mockResolvedValueOnce(view({ expected_owner: ownerB, config_toml: 'b-saved' }))
    rerender(<CodexCLIEditor ref={ref} account={account(25)} />)
    await waitFor(() => expect(screen.getByTestId('codex-cli-config')).toHaveValue('b-saved'))
    await act(async () => { pending.resolve(view({ config_toml: 'a-late-result' })); await saving })
    expect(screen.getByTestId('codex-cli-config')).toHaveValue('b-saved')
  })

  it('exposes the current enabled and runtime state without leaking extra secrets', async () => {
    const { ref } = editor(); await loaded()
    expect(ref.current!.enabled).toBe(false)
    expect(ref.current!.runtime).toEqual({ execution_available: false, bridge_enabled: true })
  })

  it('shows the runtime-unavailable notice and keeps unsaved edits local when execution is unavailable', async () => {
    const { ref } = editor(); await loaded()
    const statuses = screen.getAllByRole('status')
    expect(statuses.some(node => node.textContent === 'codexCli.account.runtimeUnavailable')).toBe(true)
    change(screen.getByTestId('codex-cli-config'), 'offline-draft')
    expect(ref.current!.prepareSave()!.payload).toEqual({ expected_owner: ownerA, config_toml: 'offline-draft' })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('does not report a late load failure after the editor is closed', async () => {
    const { ref, rerender } = editor(); await loaded()
    const pending = deferred<CodexCLIAccountView>()
    mocks.get.mockReturnValueOnce(pending.promise)
    rerender(<CodexCLIEditor ref={ref} account={account()} active={false} />)
    await waitFor(() => expect(screen.queryByTestId('codex-cli-editor')).not.toBeInTheDocument())
    rerender(<CodexCLIEditor ref={ref} account={account()} active />)
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2))
    rerender(<CodexCLIEditor ref={ref} account={account()} active={false} />)
    await act(async () => pending.reject(new Error('late-load-secret')))
    await act(async () => {})
    expect(document.body).not.toHaveTextContent('late-load-secret')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(ref.current!.prepareSave()).toBeNull()
  })

  it('keeps a late save failure off the replacement account editor', async () => {
    const pending = deferred<CodexCLIAccountView>(); const { ref, rerender } = editor(); await loaded()
    change(screen.getByTestId('codex-cli-config'), 'a-draft')
    mocks.update.mockReturnValueOnce(pending.promise)
    let saving!: Promise<unknown>; act(() => { saving = ref.current!.save(ref.current!.prepareSave()!) })
    mocks.get.mockResolvedValueOnce(view({ expected_owner: ownerB, config_toml: 'b-saved' }))
    rerender(<CodexCLIEditor ref={ref} account={account(25)} />)
    await waitFor(() => expect(screen.getByTestId('codex-cli-config')).toHaveValue('b-saved'))
    await act(async () => {
      const caught = Promise.resolve(saving).catch(error => error as Error)
      pending.reject(new Error('private-late-save-error'))
      expect((await caught).message).toBe('codexCli.account.saveFailed')
    })
    expect(screen.getByTestId('codex-cli-config')).toHaveValue('b-saved')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
