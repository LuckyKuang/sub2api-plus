import { createRef } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import OutboundIdentitySettings, { identityPayload } from '../settings/OutboundIdentitySettings'
import { identityPresets, type IdentityAccountPolicy, type IdentityPreset } from '@/api/admin/outboundIdentity'
import { renderWithQuery } from '../testUtils'

const api = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn() }))
vi.mock('@/api/admin/outboundIdentity', async importOriginal => ({ ...(await importOriginal<typeof import('@/api/admin/outboundIdentity')>()), getOutboundIdentity: api.get, updateOutboundIdentity: api.update }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('../stepUp', async importOriginal => ({ ...(await importOriginal<typeof import('../stepUp')>()), useStepUp: () => ({ run: (action: () => unknown) => action(), dialog: null }) }))
const identity = (preset: string) => ({ preset, user_agent: `${preset}/1.2.3`, originator: preset, version: preset === 'minimax' || preset === 'stepfun' ? '' : '1.2.3', source: 'compiled_default', headers: { 'User-Agent': `${preset}/1.2.3` } })
const fixture = () => ({ account_policies: [{ key: 'openai:upstream', native_preset: 'codex' as const, allowed_presets: ['claude' as const], allow_default_mapping: true }], settings: { profiles: {}, defaults: {}, future_setting: { keep: true } }, presets: identityPresets.map(identity), effective: identityPresets.map(identity), declarations: identityPresets.map(preset => ({ preset, headers: [{ name: 'X-Runtime', class: 'runtime' as const, editable: true, builtin: 'builtin', value: 'builtin' }] })) })
const mappings: [string, IdentityPreset][] = [
  ['openai:upstream', 'codex'], ['anthropic:apikey', 'claude'], ['anthropic:upstream', 'claude'],
  ['gemini:apikey', 'gemini'], ['gemini:upstream', 'gemini'], ['grok:upstream', 'grok'],
  ['antigravity:upstream', 'antigravity'], ['typesafe:apikey', 'codex'], ['opencode_go:apikey', 'codex'],
  ['cline:apikey', 'codex'], ['command_code:apikey', 'codex'], ['ollama_cloud:apikey', 'codex'],
]
const policies = (): IdentityAccountPolicy[] => mappings.map(([key, native_preset]) => ({ key, native_preset, allowed_presets: [...identityPresets], allow_default_mapping: true }))
const richFixture = () => ({ ...fixture(), account_policies: policies() })
async function chooseOption(trigger: Element, name: string | RegExp) {
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('option', { name }))
}


describe('outbound identity settings requirements', () => {
  beforeEach(() => { vi.clearAllMocks(); api.get.mockResolvedValue(fixture()); api.update.mockImplementation(async value => ({ ...fixture(), settings: value })) })
  // Success: version-only edits retain the compiled family/originator/environment declarations.
  it('saves a version-only change and preserves unknown settings', async () => {
    const ref = createRef<any>()
    renderWithQuery(<OutboundIdentitySettings ref={ref} />)
    await screen.findByTestId('outbound-identity-settings')
    const version = screen.getAllByLabelText('admin.settings.outboundIdentity.version')[0]!
    fireEvent.change(version, { target: { value: '2.0.0' } })
    await act(async () => { await ref.current!.save() })
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ future_setting: { keep: true }, profiles: expect.objectContaining({ claude: expect.objectContaining({ version: '2.0.0' }) }) })))
  })
  // Boundary: MiniMax and StepFun are versionless and expose no version control.
  it('does not invent version fields for versionless clients', async () => {
    renderWithQuery(<OutboundIdentitySettings />)
    await screen.findByTestId('outbound-identity-settings')
    expect(screen.getAllByLabelText('admin.settings.outboundIdentity.version')).toHaveLength(7)
  })
  // Success: a declaration-driven runtime override is saved separately from profiles.
  it('saves an editable runtime declaration without changing the identity triple', async () => {
    const ref = createRef<any>()
    renderWithQuery(<OutboundIdentitySettings ref={ref} />)
    await screen.findByTestId('outbound-identity-settings')
    const header = screen.getAllByLabelText('X-Runtime')[0]!
    fireEvent.input(header, { target: { value: 'configured' } })
    await act(async () => { await ref.current!.save() })
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(expect.objectContaining({ runtime: expect.objectContaining({ codex: { 'X-Runtime': 'configured' } }), profiles: {} })))
  })
  // Success/side effect: cancellation must leave the draft and issue no write.
  it('retains drafts across cancellation errors without reporting success', async () => {
    api.update.mockRejectedValue(new Error('cancelled'))
    const ref = createRef<any>()
    renderWithQuery(<OutboundIdentitySettings ref={ref} />)
    await screen.findByTestId('outbound-identity-settings')
    const version = screen.getAllByLabelText('admin.settings.outboundIdentity.version')[0]!
    fireEvent.change(version, { target: { value: '3.0.0' } })
    await act(async () => { await expect(ref.current!.save()).rejects.toThrow('cancelled') })
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1))
    expect(version).toHaveValue('3.0.0')
  })
  it('retains unknown profile and runtime fields and drops empty overrides', () => {
    const saved = { profiles: { claude: { preset: 'claude' as const, version: '1', future: 7 }, future_preset: { version: 'x' } }, defaults: {}, runtime: { future_preset: { 'X-Future': 'keep' } }, future_setting: 1 }
    expect(identityPayload(saved, { claude: { preset: 'claude', version: '', user_agent: '' } }, {}, {})).toEqual({ profiles: { claude: { preset: 'claude', version: '1', future: 7 }, future_preset: { version: 'x' } }, defaults: {}, runtime: { future_preset: { 'X-Future': 'keep' } }, future_setting: 1 })
  })
  // Boundary: compatible default mappings stay collapsed in advanced details.
  it('offers exactly twelve compatible mappings in a collapsed advanced section', async () => {
    api.get.mockResolvedValue(richFixture())
    api.update.mockImplementation(async value => ({ ...richFixture(), settings: value }))
    const ref = createRef<any>()
    renderWithQuery(<OutboundIdentitySettings ref={ref} />)
    await screen.findByTestId('outbound-identity-settings')
    const advanced = screen.getByTestId('outbound-identity-defaults')
    expect(advanced.tagName).toBe('DETAILS')
    expect(advanced.hasAttribute('open')).toBe(false)
    expect(Array.from(advanced.querySelectorAll('[data-identity-mapping]')).map(row => row.getAttribute('data-identity-mapping')).sort()).toEqual(mappings.map(([key]) => key).sort())
    const row = advanced.querySelector('[data-identity-mapping="opencode_go:apikey"]') as HTMLElement
    const trigger = within(row).getByRole('combobox')
    await chooseOption(trigger, 'Claude Code')
    await act(async () => { await ref.current!.save() })
    expect(api.update).toHaveBeenLastCalledWith(expect.objectContaining({ defaults: { 'opencode_go:apikey': 'claude' } }))
    await chooseOption(trigger, /admin\.settings\.outboundIdentity\.automatic/)
    await act(async () => { await ref.current!.save() })
    expect(api.update.mock.calls.at(-1)![0].defaults).toEqual({})
  })

  // Success: the official Grok media identity renders alongside the sampler identity.
  it('shows the official Grok media identity alongside the sampler identity', async () => {
    const view = richFixture()
    const grok = view.effective.find(item => item.preset === 'grok')!
    grok.user_agent = 'grok-shell/1.0.45 (linux; x86_64)'
    grok.headers = { 'User-Agent': grok.user_agent, 'x-grok-client-version': '1.0.45' }
    view.wire_profiles = [{ ...grok, protocol: 'grok_media', headers: { 'User-Agent': 'xai-grok-build/1.0.45', 'x-grok-client-version': '1.0.45' } }]
    api.get.mockResolvedValue(view)
    renderWithQuery(<OutboundIdentitySettings />)
    await screen.findByTestId('outbound-identity-settings')
    const group = await waitFor(() => {
      const element = document.querySelector('[data-identity-group="grok"]') as HTMLElement | null
      expect(element).not.toBeNull()
      return element!
    })
    expect(group.textContent).toContain('grok-shell/1.0.45 (linux; x86_64)')
    expect(within(group).getByTestId('outbound-identity-wire-headers').textContent).toContain('xai-grok-build/1.0.45')
    expect(group.textContent).toContain('admin.settings.outboundIdentity.grokMedia')
  })

  // Boundary: offset seconds and GLM kernel build value are explained with their control headers.
  it('explains DeepSeek offset seconds and the distinct GLM OAuth kernel build value', async () => {
    const view = richFixture()
    const deepseek = view.effective.find(item => item.preset === 'deepseek')!
    const zcode = view.effective.find(item => item.preset === 'zcode')!
    view.control_plane = [
      { ...deepseek, headers: { 'X-Client-Timezone-Offset': '-25200' } },
      { ...zcode, headers: { 'X-Os-Version': '#31-Ubuntu SMP PREEMPT_DYNAMIC Sat Apr 20 00:40:06 UTC 2024' } },
    ]
    api.get.mockResolvedValue(view)
    renderWithQuery(<OutboundIdentitySettings />)
    await screen.findByTestId('outbound-identity-settings')
    expect(screen.getByTestId('deepseek-offset-hint')).toHaveTextContent('admin.settings.outboundIdentity.deepseekOffsetHint')
    expect(screen.getByTestId('zcode-kernel-hint')).toHaveTextContent('admin.settings.outboundIdentity.zcodeKernelHint')
    expect(screen.getByText('-25200')).toBeVisible()
    expect(screen.getByText('#31-Ubuntu SMP PREEMPT_DYNAMIC Sat Apr 20 00:40:06 UTC 2024')).toBeVisible()
  })

  // Success/side effect: MiniMax timezone metadata saves without inventing a wire header.
  it('saves MiniMax timezone-only profiles without inventing a header', async () => {
    api.get.mockResolvedValue(richFixture())
    const ref = createRef<any>()
    renderWithQuery(<OutboundIdentitySettings ref={ref} />)
    await screen.findByTestId('outbound-identity-settings')
    const card = document.querySelector('[data-identity-preset="minimax"]') as HTMLElement
    await chooseOption(within(card).getByRole('combobox', { name: 'timezone' }), /Europe\/Amsterdam/)
    await act(async () => { await ref.current!.save() })
    expect(api.update).toHaveBeenLastCalledWith(expect.objectContaining({
      profiles: { minimax: { preset: 'minimax', user_agent: '', version: '', timezone: 'Europe/Amsterdam' } },
      defaults: {},
      runtime: {},
    }))
  })

  // Failure: a failed load never overwrites persisted settings or performs a save.
  it('does not overwrite persisted settings when loading fails', async () => {
    api.get.mockRejectedValueOnce(new Error('unavailable'))
    const ref = createRef<any>()
    renderWithQuery(<OutboundIdentitySettings ref={ref} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('admin.settings.outboundIdentity.loadFailed')
    await act(async () => { await expect(ref.current!.save()).rejects.toThrow('admin.settings.outboundIdentity.loadFailed') })
    expect(api.update).not.toHaveBeenCalled()
  })

  // Boundary/cancellation: dirty tracking skips unchanged saves and clears when reverted.
  it('tracks pending edits and skips an unchanged save', async () => {
    const ref = createRef<any>()
    renderWithQuery(<OutboundIdentitySettings ref={ref} />)
    await screen.findByTestId('outbound-identity-settings')
    expect(ref.current!.isDirty).toBe(false)
    await act(async () => { await ref.current!.save() })
    expect(api.update).not.toHaveBeenCalled()
    const input = screen.getAllByLabelText('admin.settings.outboundIdentity.version')[0]!
    fireEvent.change(input, { target: { value: '3.9.1' } })
    expect(ref.current!.isDirty).toBe(true)
    fireEvent.change(input, { target: { value: '' } })
    expect(ref.current!.isDirty).toBe(false)
  })

  // Success: the TypeSafe API-key mapping is configurable through the same defaults contract.
  it('exposes the typesafe API-key type default mapping', async () => {
    api.get.mockResolvedValue(richFixture())
    const ref = createRef<any>()
    renderWithQuery(<OutboundIdentitySettings ref={ref} />)
    await screen.findByTestId('outbound-identity-settings')
    const row = (await screen.findByText('TypeSafe / Jev · API Key')).closest('label') as HTMLElement
    await chooseOption(within(row).getByRole('combobox'), 'Claude Code')
    await act(async () => { await ref.current!.save() })
    expect(api.update).toHaveBeenLastCalledWith(expect.objectContaining({ defaults: { 'typesafe:apikey': 'claude' } }))
  })

  // Boundary: DeepSeek keeps its profile without a redundant type-default mapping.
  it('exposes the DeepSeek profile without a redundant type mapping', async () => {
    api.get.mockResolvedValue(richFixture())
    renderWithQuery(<OutboundIdentitySettings />)
    await screen.findByTestId('outbound-identity-settings')
    const group = await waitFor(() => {
      const element = document.querySelector('[data-identity-group="deepseek"]') as HTMLElement | null
      expect(element).not.toBeNull()
      return element!
    })
    expect(group.textContent).toContain('DeepSeek')
    expect(document.querySelector('[data-identity-preset="deepseek"]')!.textContent).toContain('deepseek/1.2.3')
    expect(document.querySelector('[data-identity-mapping="deepseek:apikey"]')).toBeNull()
  })
})
