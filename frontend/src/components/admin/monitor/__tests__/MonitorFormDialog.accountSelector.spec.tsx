import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChannelMonitor } from '@/api/admin/channelMonitor'
import MonitorFormDialog from '../MonitorFormDialog'

const api = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), templates: vi.fn(), accounts: vi.fn(), account: vi.fn(), keys: vi.fn(), rates: vi.fn() }))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI: { channelMonitor: { create: api.create, update: api.update }, channelMonitorTemplate: { list: api.templates }, accounts: { list: api.accounts, getById: api.account } } }))
vi.mock('@/api/keys', () => ({ keysAPI: { list: api.keys } }))
vi.mock('@/api/groups', () => ({ userGroupsAPI: { getUserGroupRates: api.rates } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: object) => unknown) => selector({ cachedPublicSettings: null, ...notices }), { getState: () => ({ cachedPublicSettings: null, ...notices }) }) }))

function monitor(overrides: Partial<ChannelMonitor> = {}): ChannelMonitor {
  return { id: 42, name: 'primary', provider: 'openai', api_mode: 'chat_completions', endpoint: 'https://api.example.com', api_key_masked: 'sk-t***', primary_model: 'gpt-4o-mini', extra_models: [], group_name: '', enabled: true, interval_seconds: 60, jitter_seconds: 0, created_by: 1, created_at: '', updated_at: '', availability_7d: 0, extra_models_status: [], template_id: null, extra_headers: {}, body_override_mode: 'off', body_override: null, check_mode: 'probe', account_id: null, ...overrides }
}
const view = (value: ChannelMonitor | null = null) => <MonitorFormDialog show monitor={value} />
const trigger = () => within(screen.getByTestId('monitor-linked-account')).getByRole('combobox')
async function openAccounts() {
  await click(trigger())
  return document.querySelector<HTMLElement>('.select-dropdown-portal')!
}
async function search(dropdown: HTMLElement, query: string) {
  fireEvent.change(dropdown.querySelector<HTMLInputElement>('.select-search-input')!, { target: { value: query } })
}
const choose = async (dropdown: HTMLElement, text: string) => await click([...dropdown.querySelectorAll<HTMLElement>('.select-option')].find(option => option.textContent?.includes(text))!)
const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const submit = async () => { await act(async () => { fireEvent.submit(document.querySelector<HTMLFormElement>('#channel-monitor-form')!) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const nameInput = () => screen.getByPlaceholderText('admin.channelMonitor.form.namePlaceholder')
beforeEach(() => {
  vi.resetAllMocks(); api.templates.mockResolvedValue({ items: [] }); api.accounts.mockResolvedValue({ items: [] }); api.create.mockResolvedValue({}); api.update.mockResolvedValue({})
})
describe('MonitorFormDialog linked accounts and request snapshots', () => {
  it('saves streaming selection and resets it on unsupported provider switch', async () => {
    render(view(monitor({ stream_probe: true })))
    await waitFor(() => expect(api.templates).toHaveBeenCalled())
    await click(screen.getByText('admin.channelMonitor.advanced.section'))
    const stream = screen.getByRole('checkbox', { name: 'monitorCommon.streamProbe' })
    expect(stream).toHaveAttribute('checked')
    await submit()
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(42, expect.objectContaining({ stream_probe: true })))
    await click(stream)
    await submit()
    await waitFor(() => expect(api.update).toHaveBeenLastCalledWith(42, expect.objectContaining({ stream_probe: false })))
    await click(screen.getByTestId('monitor-provider-anthropic'))
    expect(screen.queryByRole('checkbox', { name: 'monitorCommon.streamProbe' })).toBeNull()
  })
  it('loads first provider page only when quota mode is enabled', async () => {
    api.accounts.mockResolvedValue({ items: [{ id: 1, name: 'a', platform: 'anthropic' }] })
    render(view())
    await waitFor(() => expect(api.templates).toHaveBeenCalled())
    expect(api.accounts).not.toHaveBeenCalled()
    await click(screen.getByTestId('monitor-check-mode-quota'))
    await waitFor(() => expect(api.accounts).toHaveBeenCalledExactlyOnceWith(1, 50, { platform: 'anthropic' }, { signal: expect.any(AbortSignal) }))
  })
  it('debounces server search and aborts the previous request', async () => {
    vi.useFakeTimers()
    render(view())
    await act(async () => {})
    await click(screen.getByTestId('monitor-check-mode-quota'))
    await act(async () => {})
    const dropdown = await openAccounts()
    await search(dropdown, 'hidden')
    expect(api.accounts).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    expect(api.accounts).toHaveBeenCalledTimes(2)
    expect(api.accounts.mock.calls.at(-1)![2]).toEqual({ platform: 'anthropic', search: 'hidden' })
    expect(api.accounts.mock.calls[0][3].signal.aborted).toBe(true)
  })
  it('hydrates an off-page bound account and preserves its ID', async () => {
    api.account.mockResolvedValue({ id: 999, name: 'hidden gem', platform: 'anthropic' })
    render(view(monitor({ provider: 'anthropic', check_mode: 'quota', account_id: 999, endpoint: '', primary_model: 'quota' })))
    expect(await screen.findByText(/hidden gem \(#999\)/)).toBeVisible()
    expect(api.account).toHaveBeenCalledExactlyOnceWith(999)
    await submit()
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(42, expect.objectContaining({ account_id: 999 })))
  })
  it('clears a failed hydration with a visible hint and blocks submission', async () => {
    api.account.mockRejectedValue(new Error('gone'))
    render(view(monitor({ provider: 'anthropic', check_mode: 'quota', account_id: 999, endpoint: '', primary_model: 'quota' })))
    expect(await screen.findByText('admin.channelMonitor.form.linkedAccountMissing')).toBeVisible()
    await submit()
    expect(api.update).not.toHaveBeenCalled()
    expect(notices.showError).toHaveBeenCalledWith('admin.channelMonitor.linkedAccountRequired')
  })
  it('shows OpenAI quota hint only on the matching provider', async () => {
    render(view())
    expect(screen.queryByText('admin.channelMonitor.form.openAIQuotaProbeHint')).toBeNull()
    await click(screen.getByTestId('monitor-check-mode-quota'))
    expect(screen.queryByText('admin.channelMonitor.form.openAIQuotaProbeHint')).toBeNull()
    await click(screen.getByTestId('monitor-provider-openai'))
    expect(screen.getByText('admin.channelMonitor.form.openAIQuotaProbeHint')).toBeVisible()
  })
  it('pins a picked account when later search hides it and clears binding on provider switch', async () => {
    vi.useFakeTimers()
    api.accounts.mockResolvedValueOnce({ items: [{ id: 1, name: 'alpha', platform: 'anthropic' }, { id: 2, name: 'beta', platform: 'anthropic' }] }).mockResolvedValueOnce({ items: [{ id: 2, name: 'beta', platform: 'anthropic' }] })
    render(view())
    await act(async () => {})
    await click(screen.getByTestId('monitor-check-mode-quota'))
    await act(async () => {})
    const dropdown = await openAccounts()
    await choose(dropdown, 'alpha (#1)')
    expect(trigger()).toHaveTextContent('alpha (#1)')
    const reopened = await openAccounts()
    await search(reopened, 'beta')
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    expect(trigger()).toHaveTextContent('alpha (#1)')
    await change(nameInput(), 'my monitor')
    await submit()
    await act(async () => {})
    expect(api.create).toHaveBeenCalledWith(expect.objectContaining({ account_id: 1 }))
    await click(screen.getByTestId('monitor-provider-openai'))
    expect(trigger()).toHaveTextContent('linkedAccountPlaceholder')
  })
  it('restores probe mode and clears the quota placeholder when leaving antigravity', async () => {
    api.account.mockRejectedValue(new Error('gone'))
    render(view(monitor({ provider: 'antigravity', check_mode: 'quota', account_id: 7, endpoint: '', primary_model: 'quota' })))
    await act(async () => {})
    await click(screen.getByTestId('monitor-provider-anthropic'))
    const model = screen.getByTestId('monitor-primary-model')
    expect(model).toHaveValue('')
    await submit()
    expect(api.update).not.toHaveBeenCalled()
    await change(model, 'claude-sonnet-4-5')
    await submit()
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(42, expect.objectContaining({ check_mode: 'probe', primary_model: 'claude-sonnet-4-5' })))
  })
  it('uses account_id=0 only for update unbinding and null for create', async () => {
    api.account.mockRejectedValue(new Error('gone'))
    const first = render(view(monitor({ provider: 'anthropic', check_mode: 'quota', account_id: 999, endpoint: '', primary_model: 'quota' })))
    await act(async () => {})
    await click(screen.getByTestId('monitor-check-mode-probe'))
    await change(screen.getByTestId('monitor-primary-model'), 'claude-sonnet')
    await submit()
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(42, expect.objectContaining({ account_id: 0 })))
    first.unmount()
    render(view())
    await change(nameInput(), 'new monitor')
    await change(screen.getByTestId('monitor-primary-model'), 'claude-sonnet')
    await submit()
    await waitFor(() => expect(api.create).toHaveBeenCalledWith(expect.objectContaining({ check_mode: 'probe', account_id: null })))
  })
})
