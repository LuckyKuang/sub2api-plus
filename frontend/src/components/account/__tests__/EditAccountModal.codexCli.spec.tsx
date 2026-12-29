import { describe, expect, it, vi } from 'vitest'
import { account, change, click, cliView, deferred, modal, mocks, oauthAccount, owner, ready, rerenderModal, submit, testId, text } from './EditAccountModal.testUtils'

const setups = vi.hoisted(() => [] as Record<string, any>[])
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return { ...actual, useSetup: (setup: Parameters<typeof actual.useSetup>[0], props: unknown) => {
    const state = actual.useSetup(setup, props)
    setups.push(state)
    return state
  } }
})
const modalState = () => setups.filter(state => typeof state.handleSubmit === 'function').at(-1)!

// Save order and both write barriers follow docs/OUTBOUND_IDENTITY.md and the
// Codex CLI owner CAS: general credentials must land before the CLI grant.
describe('EditAccountModal Codex CLI saves', () => {
  it.each(['off', 'unknown', 'failed'])('hides CLI editing without leaking runtime diagnostics when %s', async state => {
    if (state === 'off') mocks.runtime.mockResolvedValue({ execution_available: true, bridge_enabled: false })
    if (state === 'unknown') mocks.runtime.mockResolvedValue({ execution_available: true })
    if (state === 'failed') mocks.runtime.mockRejectedValue(new Error('private-runtime-diagnostic'))
    modal(oauthAccount())
    await vi.waitFor(() => expect(mocks.runtime).toHaveBeenCalled())
    expect(testId('codex-cli-editor')).toBeNull()
    expect(modalState().codexCLIEditor.value).not.toBeNull()
    expect(modalState().codexCLIEditor.value!.prepareSave()).toBeNull()
    await submit()
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.cliUpdate).not.toHaveBeenCalled()
    expect(document.body).not.toHaveTextContent('private-runtime-diagnostic')
  })

  it('rejects enabling the CLI when execution is unavailable before either write', async () => {
    mocks.runtime.mockResolvedValue({ execution_available: false, bridge_enabled: true })
    modal(oauthAccount())
    await ready('codex-cli-config')
    expect(testId('codex-cli-mode')).toBeDisabled()
    await submit()
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.cliUpdate).not.toHaveBeenCalled()
  })

  it('preserves a custom CLI config on an unrelated save and keeps editor placement', async () => {
    const custom = 'sandbox_mode = "workspace-write"\nmodel = "gpt-6.1-sol"\n'
    mocks.cliGet.mockResolvedValue({ ...cliView(), config_toml: custom })
    modal(oauthAccount())
    expect(await ready('codex-cli-config')).toHaveValue(custom)
    expect(testId('edit-openai-account-user-agent').parentElement?.nextElementSibling).toBe(testId('codex-cli-editor'))
    expect(testId('codex-cli-editor').nextElementSibling).toHaveTextContent('admin.accounts.openai.oauthSessionSharing')
    await submit()
    expect(mocks.cliUpdate).not.toHaveBeenCalled()
  })

  it('saves API-key bridge settings without an OAuth auth patch', async () => {
    const value = account({ id: 41, type: 'apikey', oauth_credential_owner: '', credentials: { api_key: 'private', base_url: 'https://api.openai.com' } })
    mocks.cliGet.mockResolvedValue({ ...cliView(), auth: { auth_mode: 'apikey', tokens: {} }, oauth_credential_owner: '' })
    modal(value)
    await ready('codex-cli-config')
    expect(await ready('codex-cli-mode')).toHaveAttribute('aria-checked', 'false')
    expect(testId('codex-cli-workspace')).toBeNull()
    change(document.querySelector('input[type="text"]')!, 'Renamed')
    await click(await ready('codex-cli-mode'))
    await submit()
    expect(mocks.cliUpdate).toHaveBeenCalledExactlyOnceWith(41, { expected_owner: owner, enabled: true, config_toml: cliView().config_toml })
    expect(mocks.update.mock.calls[0][1].name).toBe('Renamed')
  })

  it.each([{}, { base_url: '' }])('preserves implicit API-key destination on CLI-only save: %j', async credentials => {
    const value = account({ id: 41, oauth_credential_owner: '', credentials, credentials_status: { has_api_key: true } })
    mocks.cliGet.mockResolvedValue({ ...cliView(), auth: { auth_mode: 'apikey', tokens: {} }, oauth_credential_owner: '' })
    modal(value)
    await click(await ready('codex-cli-mode'))
    await submit()
    const saved = mocks.update.mock.calls[0][1].credentials
    expect(Object.hasOwn(saved, 'base_url')).toBe(Object.hasOwn(credentials, 'base_url'))
    expect(saved.base_url).toBe((credentials as any).base_url)
    expect(mocks.cliUpdate).toHaveBeenCalledTimes(1)
    expect(mocks.error).not.toHaveBeenCalled()
  })

  it.each(['api_key', 'base_url'])('rejects combined %s and CLI edits before either write, retaining drafts', async field => {
    const value = account({ id: 41, oauth_credential_owner: '', credentials: { base_url: 'https://api.openai.com' }, credentials_status: { has_api_key: true } })
    mocks.cliGet.mockResolvedValue({ ...cliView(), auth: { auth_mode: 'apikey', tokens: {} }, oauth_credential_owner: '' })
    modal(value)
    const input = field === 'api_key' ? document.querySelector('input[type="password"]')! : document.querySelector('input[placeholder="https://api.openai.com"]')!
    const replacement = field === 'api_key' ? 'replacement' : 'https://new.example/v1'
    change(input, replacement)
    change(await ready('codex-cli-config'), 'sandbox_mode = "read-only"')
    await submit()
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.cliUpdate).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalledWith('codexCli.account.saveCredentialsFirst')
    expect(input).toHaveValue(replacement)
    expect(testId('codex-cli-config')).toHaveValue('sandbox_mode = "read-only"')
  })

  it('allows a redacted API-key replacement without CLI edits', async () => {
    const value = account({ id: 41, oauth_credential_owner: '', credentials: { base_url: 'https://api.openai.com' }, credentials_status: { has_api_key: true } })
    mocks.cliGet.mockResolvedValue({ ...cliView(), auth: { auth_mode: 'apikey', tokens: {} }, oauth_credential_owner: '' })
    modal(value)
    change(document.querySelector('input[type="password"]')!, 'replacement-api-key')
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.api_key).toBe('replacement-api-key')
    expect(mocks.cliUpdate).not.toHaveBeenCalled()
  })

  it('saves unrelated edits without writing CLI defaults or credentials', async () => {
    modal(oauthAccount())
    await submit()
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.cliUpdate).not.toHaveBeenCalled()
    expect(mocks.success).toHaveBeenCalledWith('admin.accounts.accountUpdated')
  })

  it.each(['X-OpenAI-Actor-Authorization', 'x-openai-actor-authorization', 'X-OPENAI-ACTOR-AUTHORIZATION'])('rejects unchanged legacy actor override %s before either write', async name => {
    const value = account({ id: 41, oauth_credential_owner: '', credentials: { api_key: 'private', base_url: 'https://api.openai.com', header_override_enabled: true, header_overrides: { [name]: 'Bearer foreign', 'x-route': 'primary' } } })
    mocks.cliGet.mockResolvedValue({ ...cliView(), auth: { auth_mode: 'apikey', tokens: {} }, oauth_credential_owner: '' })
    modal(value)
    await submit()
    expect(mocks.error).toHaveBeenCalledWith('admin.accounts.headerOverride.blockedName')
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.cliUpdate).not.toHaveBeenCalled()
    await click(testId('header-overrides').querySelector('button')!)
    await submit()
    expect(mocks.update.mock.calls[0][1].credentials.header_overrides).toEqual({ 'x-route': 'primary' })
    expect(mocks.cliUpdate).not.toHaveBeenCalled()
  })

  it('saves the account before replacing a CLI secret and never sends that secret to the account API', async () => {
    const calls: string[] = []
    mocks.update.mockImplementationOnce(async () => { calls.push('account'); return account() })
    mocks.cliUpdate.mockImplementationOnce(async () => { calls.push('cli'); return cliView() })
    modal(oauthAccount())
    await ready('codex-cli-config')
    change(document.getElementById('codex-cli-access_token-action-1')!, 'replace')
    change(await ready('codex-cli-access_token-value'), 'new-owner-secret')
    expect(mocks.update).not.toHaveBeenCalled()
    await submit()
    expect(calls).toEqual(['account', 'cli'])
    expect(mocks.cliUpdate).toHaveBeenCalledWith(1, { expected_owner: owner, config_toml: cliView().config_toml, auth: { auth_mode: 'chatgpt', tokens: { access_token: 'new-owner-secret' } } })
    expect(JSON.stringify(mocks.update.mock.calls)).not.toContain('new-owner-secret')
  })

  it('cancels without writes', async () => {
    modal(oauthAccount())
    change(await ready('codex-cli-config'), 'draft-only')
    await click(text('common.cancel'))
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.cliUpdate).not.toHaveBeenCalled()
  })

  it.each([[null, 7], [7, null]])('rejects proxy change %s to %s with CLI edits before either write', async (originalProxy, selectedProxy) => {
    modal(account({ proxy_id: originalProxy as number | null }))
    change(document.querySelector('input[aria-label="proxy"]')!, selectedProxy === null ? '' : String(selectedProxy))
    change(await ready('codex-cli-config'), 'sandbox_mode = "read-only"')
    await submit()
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.cliUpdate).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalledWith('codexCli.account.saveProxyFirst')
    expect(testId('codex-cli-config')).toHaveValue('sandbox_mode = "read-only"')
  })

  it('saves a proxy independently, then binds reopened CLI edits to the reloaded owner', async () => {
    const nextOwner = 'd'.repeat(64)
    const saved = { ...oauthAccount(), proxy_id: 7, oauth_credential_owner: nextOwner }
    mocks.update.mockResolvedValue(saved)
    const view = modal(oauthAccount())
    change(document.querySelector('input[aria-label="proxy"]')!, '7')
    await submit()
    expect(mocks.update.mock.calls[0][1]).toMatchObject({ proxy_id: 7 })
    expect(mocks.cliUpdate).not.toHaveBeenCalled()
    await rerenderModal(view, saved, false)
    mocks.cliGet.mockResolvedValue({ ...cliView(), expected_owner: nextOwner, oauth_credential_owner: nextOwner })
    mocks.cliUpdate.mockResolvedValue({ ...cliView(), expected_owner: nextOwner, oauth_credential_owner: nextOwner })
    await rerenderModal(view, saved)
    change(await ready('codex-cli-config'), 'sandbox_mode = "read-only"')
    await submit()
    expect(mocks.update).toHaveBeenCalledTimes(2)
    expect(mocks.cliUpdate).toHaveBeenCalledExactlyOnceWith(1, { expected_owner: nextOwner, config_toml: 'sandbox_mode = "read-only"' })
  })

  it('rejects an empty replacement before persisting the account', async () => {
    modal(oauthAccount())
    await ready('codex-cli-config')
    change(document.getElementById('codex-cli-refresh_token-action-1')!, 'replace')
    await submit()
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.cliUpdate).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalledWith('codexCli.account.replacementRequired')
  })

  it('retains the CLI draft and reports partial success without leaking the API error', async () => {
    mocks.cliUpdate.mockRejectedValueOnce({ status: 409, message: 'credential-secret' })
    modal(oauthAccount())
    change(await ready('codex-cli-config'), 'sandbox_mode = "read-only"')
    await submit()
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.cliUpdate).toHaveBeenCalledTimes(1)
    expect(mocks.error).toHaveBeenCalledWith('codexCli.account.partialSave')
    expect(mocks.success).not.toHaveBeenCalled()
    expect(testId('codex-cli-config')).toHaveValue('sandbox_mode = "read-only"')
    expect(document.body).not.toHaveTextContent('credential-secret')
  })

  it('does not save CLI when the account update fails', async () => {
    mocks.update.mockRejectedValueOnce(new Error('account failed'))
    modal(oauthAccount())
    change(await ready('codex-cli-config'), 'sandbox_mode = "read-only"')
    await submit()
    expect(mocks.cliUpdate).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
  })

  it('does not submit an old CLI draft after the selected account changes during Save', async () => {
    const pending = deferred<Account>()
    mocks.update.mockReturnValueOnce(pending.promise)
    const view = modal(oauthAccount())
    change(await ready('codex-cli-config'), 'old-account-draft')
    await submit()
    await rerenderModal(view, account({ id: 42 }))
    pending.resolve(account())
    await vi.waitFor(() => expect(testId('codex-cli-config')).toHaveValue(cliView().config_toml))
    expect(mocks.cliUpdate).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
  })
})
