import { createRef } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import OutboundIdentitySettings, { identityPayload } from '../settings/OutboundIdentitySettings'
import { identityPresets } from '@/api/admin/outboundIdentity'
import { renderWithQuery } from '../testUtils'

const api = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn() }))
vi.mock('@/api/admin/outboundIdentity', async importOriginal => ({ ...(await importOriginal<typeof import('@/api/admin/outboundIdentity')>()), getOutboundIdentity: api.get, updateOutboundIdentity: api.update }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../stepUp', async importOriginal => ({ ...(await importOriginal<typeof import('../stepUp')>()), useStepUp: () => ({ run: (action: () => unknown) => action(), dialog: null }) }))
const identity = (preset: string) => ({ preset, user_agent: `${preset}/1.2.3`, originator: preset, version: preset === 'minimax' || preset === 'stepfun' ? '' : '1.2.3', source: 'compiled_default', headers: { 'User-Agent': `${preset}/1.2.3` } })
const fixture = () => ({ account_policies: [{ key: 'openai:upstream', native_preset: 'codex' as const, allowed_presets: ['claude' as const], allow_default_mapping: true }], settings: { profiles: {}, defaults: {}, future_setting: { keep: true } }, presets: identityPresets.map(identity), effective: identityPresets.map(identity), declarations: identityPresets.map(preset => ({ preset, headers: [{ name: 'X-Runtime', class: 'runtime' as const, editable: true, builtin: 'builtin', value: 'builtin' }] })) })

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
})
