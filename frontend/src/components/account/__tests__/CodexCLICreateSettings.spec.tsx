import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CodexCLICreateSettings from '../CodexCLICreateSettings'
const runtime = vi.hoisted(() => vi.fn())
vi.mock('@/api/admin/codexCliRuntime', () => ({ getCodexCLIRuntime: runtime }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const config = 'sandbox_mode = "danger-full-access"\napproval_policy = "never"\ncli_auth_credentials_store = "file"\n'
function view(active = true, enabled = false, configToml = '') { const ref = createRef<any>(); const initialize = vi.fn(), update = vi.fn(); const rendered = render(<CodexCLICreateSettings ref={ref} active={active} enabled={enabled} configToml={configToml} onInitializeConfigToml={initialize} onUpdateConfigToml={update} onUpdateEnabled={update} />); return { ref, initialize, update, ...rendered } }
beforeEach(() => { runtime.mockReset().mockResolvedValue({ execution_available: true, bridge_enabled: true, default_config_toml: config }) })
describe('Codex CLI creation settings parity', () => {
  it.each(['off', 'unknown', 'failed'])('hides the section when permission is %s', async state => { if (state === 'off') runtime.mockResolvedValue({ execution_available: true, bridge_enabled: false }); if (state === 'unknown') runtime.mockResolvedValue({ execution_available: true }); if (state === 'failed') runtime.mockRejectedValue(new Error('private-runtime-diagnostic')); const { ref } = view(); expect(ref.current.prepareCreate()).toBeNull(); await act(async () => {}); expect(screen.queryByTestId('codex-cli-create-settings')).not.toBeInTheDocument(); expect(ref.current.prepareCreate()).toBeNull(); expect(document.body).not.toHaveTextContent('private-runtime-diagnostic') })
  it('initializes defaults only after permission resolves and emits local config edits', async () => { const { initialize, update } = view(); expect(screen.queryByTestId('codex-cli-create-settings')).not.toBeInTheDocument(); await waitFor(() => expect(initialize).toHaveBeenCalledExactlyOnceWith(config)); fireEvent.input(screen.getByTestId('codex-cli-create-config'), { target: { value: 'sandbox_mode = "workspace-write"' } }); expect(update).toHaveBeenCalledWith('sandbox_mode = "workspace-write"'); expect(document.querySelector('input[type="password"]')).not.toBeInTheDocument() })
  it('rechecks permission on reopen and never submits a hidden draft', async () => { const first = view(); await waitFor(() => expect(screen.getByTestId('codex-cli-create-settings')).toBeInTheDocument()); first.rerender(<CodexCLICreateSettings ref={first.ref} active={false} enabled configToml="draft" onInitializeConfigToml={first.initialize} onUpdateConfigToml={first.update} />); await act(async () => {}); expect(first.ref.current.prepareCreate()).toBeNull(); runtime.mockResolvedValueOnce({ execution_available: true, bridge_enabled: false }); first.rerender(<CodexCLICreateSettings ref={first.ref} active enabled configToml="draft" onInitializeConfigToml={first.initialize} onUpdateConfigToml={first.update} />); await waitFor(() => expect(runtime).toHaveBeenCalledTimes(2)); expect(screen.queryByTestId('codex-cli-create-settings')).not.toBeInTheDocument(); expect(first.ref.current.prepareCreate()).toBeNull(); expect(first.update).not.toHaveBeenCalled() })
  it('preserves custom drafts through enable toggles and reopening', async () => { const custom = 'sandbox_mode = "workspace-write"\nmodel = "gpt-6.1-sol"\n'; const first = view(true, false, custom); await waitFor(() => expect(screen.getByTestId('codex-cli-create-config')).toHaveValue(custom)); first.rerender(<CodexCLICreateSettings ref={first.ref} active enabled configToml={custom} />); expect(first.ref.current.prepareCreate()).toEqual({ enabled: true, config_toml: custom }); first.rerender(<CodexCLICreateSettings ref={first.ref} active={false} enabled configToml={custom} />); await act(async () => {}); first.rerender(<CodexCLICreateSettings ref={first.ref} active enabled configToml={custom} />); await waitFor(() => expect(runtime).toHaveBeenCalledTimes(2)); expect(screen.getByTestId('codex-cli-create-config')).toHaveValue(custom); expect(first.initialize).not.toHaveBeenCalled() })
  it('ignores readiness received after the form closes', async () => { let resolve!: (value: unknown) => void; runtime.mockReturnValueOnce(new Promise(yes => { resolve = yes })); const first = view(); first.rerender(<CodexCLICreateSettings ref={first.ref} active={false} enabled={false} configToml="" />); await act(async () => resolve({ execution_available: true, bridge_enabled: true, default_config_toml: config })); expect(screen.queryByTestId('codex-cli-create-settings')).not.toBeInTheDocument(); expect(first.initialize).not.toHaveBeenCalled() })
  it('shows controls only after enabled permission resolves and emits mode toggles', async () => {
    let resolve!: (value: unknown) => void
    runtime.mockReturnValueOnce(new Promise(done => { resolve = done }))
    const { initialize, update } = view()
    expect(screen.queryByTestId('codex-cli-create-settings')).not.toBeInTheDocument()
    await act(async () => resolve({ execution_available: true, bridge_enabled: true, default_config_toml: config }))
    expect(screen.getByTestId('codex-cli-create-settings')).toBeInTheDocument()
    expect(initialize).toHaveBeenCalledExactlyOnceWith(config)
    fireEvent.click(screen.getByTestId('codex-cli-create-mode'))
    expect(update).toHaveBeenCalledWith(true)
  })
})
