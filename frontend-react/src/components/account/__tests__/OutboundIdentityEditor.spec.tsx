import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import OutboundIdentityEditor from '../OutboundIdentityEditor'
import { getOutboundIdentity, identityNames, identityPresets, previewOutboundIdentity, type IdentityAccountPolicy, type IdentityPreset, type OutboundIdentityView } from '@/api/admin/outboundIdentity'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/api/admin/outboundIdentity', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/admin/outboundIdentity')>(),
  getOutboundIdentity: vi.fn(), previewOutboundIdentity: vi.fn(),
}))

function policies(): IdentityAccountPolicy[] {
  const compatible: [string, IdentityPreset][] = [
    ['openai:upstream', 'codex'], ['anthropic:apikey', 'claude'], ['anthropic:upstream', 'claude'],
    ['gemini:apikey', 'gemini'], ['gemini:upstream', 'gemini'], ['grok:upstream', 'grok'],
    ['antigravity:upstream', 'antigravity'], ['typesafe:apikey', 'codex'], ['opencode_go:apikey', 'codex'],
  ]
  const fixed: [string, IdentityPreset][] = [
    ['grok:oauth', 'grok'], ['grok:apikey', 'grok'], ['openai:apikey', 'codex'], ['openai:oauth', 'codex'], ['openai:setup-token', 'codex'],
    ['deepseek:oauth', 'deepseek'], ['deepseek:apikey', 'deepseek'], ['kimi:oauth', 'kimi'], ['kimi:apikey', 'kimi'],
    ['minimax:oauth', 'minimax'], ['minimax:apikey', 'minimax_apikey'], ['zhipu:oauth', 'zcode'], ['zhipu:apikey', 'zcode'],
    ['stepfun:oauth', 'stepfun'], ['stepfun:apikey', 'stepfun'], ['anthropic:oauth', 'claude'], ['anthropic:setup-token', 'claude'],
    ['anthropic:bedrock', 'claude'], ['anthropic:service_account', 'claude'], ['gemini:service_account', 'gemini'],
  ]
  return [...compatible.map(([key, native_preset]) => ({ key, native_preset, allowed_presets: [...identityPresets], allow_default_mapping: true })),
    ...fixed.map(([key, native_preset]) => ({ key, native_preset, allowed_presets: [native_preset], allow_default_mapping: false }))]
}
function declarations(): OutboundIdentityView {
  return { account_policies: policies(), settings: { profiles: {}, defaults: {} }, presets: [], effective: [], declarations: [{ preset: 'kimi', headers: [
    { name: 'User-Agent', class: 'derived', editable: false, builtin: 'kimi-code-cli/2.2.0', value: 'kimi-code-cli/2.2.0' },
    { name: 'X-Msh-Platform', class: 'pinned', editable: false, builtin: 'kimi_code_cli', value: 'kimi_code_cli' },
    { name: 'X-Msh-Version', class: 'derived', editable: false, builtin: '2.2.0', value: '2.2.0' },
    { name: 'X-Msh-Device-Name', class: 'runtime', editable: true, builtin: 'kimi-gateway', value: 'kimi-gateway' },
    { name: 'X-Msh-Device-Model', class: 'pinned', editable: false, builtin: 'Linux 6.8.0-31-generic x64', value: 'Linux 6.8.0-31-generic x64' },
    { name: 'X-Msh-Os-Version', class: 'pinned', editable: false, builtin: '6.8.0-31-generic', value: '6.8.0-31-generic' },
    { name: 'X-Msh-Device-Id', class: 'runtime', editable: true, builtin: '11111111-1111-4111-8111-111111111111', value: '11111111-1111-4111-8111-111111111111' },
  ] }] }
}
const update = vi.fn()
const view = (props: Partial<Parameters<typeof OutboundIdentityEditor>[0]> = {}) => <OutboundIdentityEditor platform="anthropic" accountType="oauth" modelValue={null} onUpdateModelValue={update} {...props} />
const resolved = (preset = 'claude', headers = { 'User-Agent': 'claude-cli/2.9.1 (external, cli)' }) => ({ preset, user_agent: 'claude-cli/2.9.1 (external, cli)', originator: 'claude-cli', version: '2.9.1', source: 'global', headers })
async function choose(label: string | RegExp, trigger = screen.getByRole('combobox', { name: 'admin.settings.outboundIdentity.title' })) {
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('option', { name: label }))
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getOutboundIdentity).mockResolvedValue(declarations())
  vi.mocked(previewOutboundIdentity).mockResolvedValue(resolved())
})
afterEach(() => vi.restoreAllMocks())

describe('OutboundIdentityEditor policy parity', () => {
  it('limits native OAuth to its own client family and previews inheritance', async () => {
    render(view())
    expect(await screen.findByTestId('fixed-identity-family')).toBeVisible()
    expect(screen.queryByRole('combobox', { name: 'admin.settings.outboundIdentity.title' })).toBeNull()
    await waitFor(() => expect(previewOutboundIdentity).toHaveBeenCalledWith('anthropic', 'oauth', undefined))
    expect(await screen.findByText(/claude-cli\/2\.9\.1/)).toBeVisible()
    expect(screen.getByText(/sources.global/)).toBeVisible()
  })

  it.each([['openai', 'upstream'], ['gemini', 'apikey'], ['anthropic', 'apikey'], ['antigravity', 'upstream'], ['typesafe', 'apikey'], ['opencode_go', 'apikey']] as const)('lets compatible %s/%s accounts select an existing identity', async (platform, accountType) => {
    const { rerender } = render(view({ platform, accountType }))
    const trigger = await screen.findByRole('combobox', { name: 'admin.settings.outboundIdentity.title' })
    await userEvent.setup().click(trigger)
    expect(screen.getAllByRole('option').map(option => option.textContent?.replace(/✓$/, ''))).toEqual(['admin.settings.outboundIdentity.inherit', ...identityPresets.map(preset => (identityNames[preset]))])
    await userEvent.setup().click(screen.getByRole('option', { name: 'Grok' }))
    expect(update).toHaveBeenLastCalledWith({ preset: 'grok' })
    rerender(view({ platform, accountType, modelValue: { preset: 'grok', version: '3.9.1' } }))
    await waitFor(() => expect(previewOutboundIdentity).toHaveBeenLastCalledWith(platform, accountType, { preset: 'grok', version: '3.9.1' }))
    await choose('admin.settings.outboundIdentity.inherit')
    expect(update).toHaveBeenLastCalledWith(null)
  })

  it.each([
    ['grok', 'apikey'], ['openai', 'apikey'], ['deepseek', 'apikey'], ['deepseek', 'oauth'], ['kimi', 'apikey'], ['kimi', 'oauth'],
    ['minimax', 'apikey'], ['minimax', 'oauth'], ['zhipu', 'apikey'], ['zhipu', 'oauth'], ['stepfun', 'apikey'], ['stepfun', 'oauth'],
    ['anthropic', 'bedrock'], ['anthropic', 'service_account'], ['gemini', 'service_account'],
  ] as const)('pins the client family for %s/%s without a family dropdown', async (platform, accountType) => {
    render(view({ platform, accountType }))
    expect(await screen.findByTestId('fixed-identity-family')).toBeVisible()
    expect(screen.queryByRole('combobox', { name: 'admin.settings.outboundIdentity.title' })).toBeNull()
  })

  it('allows a native account version override and restores inheritance', async () => {
    const { rerender } = render(view({ platform: 'deepseek', accountType: 'apikey' }))
    const version = await screen.findByRole('textbox', { name: 'admin.settings.outboundIdentity.version' })
    fireEvent.input(version, { target: { value: '0.3.0' } })
    expect(update).toHaveBeenLastCalledWith({ preset: 'deepseek', version: '0.3.0' })
    rerender(view({ platform: 'deepseek', accountType: 'apikey', modelValue: { preset: 'deepseek', version: '0.3.0' } }))
    fireEvent.click(await screen.findByRole('button', { name: 'admin.settings.outboundIdentity.inherit' }))
    expect(update).toHaveBeenLastCalledWith(null)
  })

  it('does not expose an unrestricted selector when policy loading fails', async () => {
    vi.mocked(getOutboundIdentity).mockRejectedValueOnce(new Error('unavailable'))
    render(view({ platform: 'kimi', accountType: 'apikey' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('loadFailed')
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('keeps a loaded account override while policy is pending', async () => {
    let resolvePolicy!: (value: OutboundIdentityView) => void
    vi.mocked(getOutboundIdentity).mockReturnValueOnce(new Promise(resolve => { resolvePolicy = resolve }))
    const { rerender } = render(view({ platform: 'deepseek', accountType: 'apikey' }))
    rerender(view({ platform: 'kimi', accountType: 'apikey', modelValue: { preset: 'kimi', version: '2.2.0' } }))
    expect(update).not.toHaveBeenCalled()
    await act(async () => resolvePolicy(declarations()))
    expect(await screen.findByRole('textbox', { name: 'admin.settings.outboundIdentity.version' })).toHaveValue('2.2.0')
    expect(update).not.toHaveBeenCalled()
  })

  it('keeps MiniMax API-key SDK version read-only and OAuth native', async () => {
    const { rerender } = render(view({ platform: 'minimax', accountType: 'apikey', modelValue: { preset: 'minimax_apikey' } }))
    expect(await screen.findByText(/pinnedSdkHint/)).toBeVisible()
    expect(screen.queryByRole('textbox')).toBeNull()
    rerender(view({ platform: 'minimax', accountType: 'oauth', modelValue: { preset: 'minimax' } }))
    expect(await screen.findByText(/versionlessHint/)).toBeVisible()
    expect(screen.queryByRole('combobox', { name: 'admin.settings.outboundIdentity.title' })).toBeNull()
  })

  it('uses the resolved type mapping for inherited timezone controls', async () => {
    vi.mocked(previewOutboundIdentity).mockResolvedValue({ ...resolved('minimax_apikey', {}), timezone: 'Asia/Shanghai' })
    render(view({ platform: 'gemini', accountType: 'apikey' }))
    const timezone = await screen.findByRole('combobox', { name: 'timezone' })
    await waitFor(() => expect(timezone).toHaveTextContent('Asia/Shanghai'))
    await choose(/\) UTC$/, timezone)
    expect(update).toHaveBeenLastCalledWith({ preset: 'minimax_apikey', timezone: 'UTC' })
  })

  it('sets and clears account timezone while retaining its preset', async () => {
    vi.mocked(previewOutboundIdentity).mockResolvedValue(resolved('minimax'))
    const { rerender } = render(view({ platform: 'minimax', accountType: 'oauth' }))
    const timezone = await screen.findByRole('combobox', { name: 'timezone' })
    await choose(/\) Asia\/Shanghai$/, timezone)
    expect(update).toHaveBeenLastCalledWith({ preset: 'minimax', timezone: 'Asia/Shanghai' })
    rerender(view({ platform: 'minimax', accountType: 'oauth', modelValue: { preset: 'minimax', timezone: 'Asia/Shanghai' } }))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'timezone' })).toHaveTextContent('Asia/Shanghai'))
    await choose(/admin.settings.outboundIdentity.inherit/, screen.getByRole('combobox', { name: 'timezone' }))
    expect(update).toHaveBeenLastCalledWith({ preset: 'minimax' })
  })

  it('keeps fixed environment read-only and device information editable', async () => {
    const { rerender } = render(view({ platform: 'kimi', accountType: 'oauth', modelValue: { preset: 'kimi' } }))
    const environment = await screen.findByTestId('identity-environment-summary')
    expect(environment).toHaveTextContent('Ubuntu 24.04')
    expect(within(environment).queryByRole('textbox')).toBeNull()
    expect(screen.getByRole('textbox', { name: 'X-Msh-Device-Id' })).toBeVisible()
    expect(screen.queryByRole('textbox', { name: 'X-Msh-Device-Model' })).toBeNull()
    rerender(view({ platform: 'kimi', accountType: 'oauth' }))
    fireEvent.input(await screen.findByRole('textbox', { name: 'X-Msh-Device-Name' }), { target: { value: ' gateway-2 ' } })
    expect(update).toHaveBeenLastCalledWith({ preset: 'kimi', headers: { 'X-Msh-Device-Name': 'gateway-2' } })
  })

  it('retains the established Codex editor for native OpenAI OAuth', async () => {
    const { container } = render(view({ platform: 'openai', accountType: 'oauth' }))
    expect(container.querySelector('section')).toBeNull()
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 275)) })
    expect(previewOutboundIdentity).not.toHaveBeenCalled()
  })

  it('includes the existing Codex UA when previewing an OpenAI API-key account', async () => {
    const ua = 'codex-tui/0.1.0 (Linux; x86_64)'
    render(view({ platform: 'openai', accountType: 'apikey', codexUserAgent: ua }))
    await waitFor(() => expect(previewOutboundIdentity).toHaveBeenCalledWith('openai', 'apikey', undefined, ua))
  })

  it('shows preview failure without displaying stale identity data', async () => {
    let rejectOld!: (error: Error) => void
    vi.mocked(previewOutboundIdentity).mockReturnValueOnce(new Promise((_, reject) => { rejectOld = reject }))
    const { rerender } = render(view({ platform: 'gemini', accountType: 'apikey' }))
    await waitFor(() => expect(previewOutboundIdentity).toHaveBeenCalledOnce())
    rerender(view({ platform: 'deepseek', accountType: 'oauth', modelValue: { preset: 'deepseek' } }))
    await act(async () => rejectOld(new Error('unavailable')))
    expect(await screen.findByText(/claude-cli\/2\.9\.1/)).toBeVisible()
    expect(screen.queryByRole('alert')).toBeNull()
    vi.mocked(previewOutboundIdentity).mockRejectedValueOnce(new Error('unavailable'))
    rerender(view({ platform: 'deepseek', accountType: 'oauth', modelValue: { preset: 'deepseek', version: '0.3.0' } }))
    expect(await screen.findByRole('alert')).toHaveTextContent('previewFailed')
    expect(screen.queryByText(/claude-cli\/2\.9\.1/)).toBeNull()
  })

  it('renders effective request headers and hides version for the versionless MiniMax family', async () => {
    vi.mocked(previewOutboundIdentity).mockResolvedValue({ ...resolved('minimax', { 'User-Agent': 'MiniMaxAgent' }), user_agent: 'MiniMaxAgent', originator: 'MiniMaxAgent', version: '', source: 'account' })
    render(view({ platform: 'minimax', accountType: 'oauth', modelValue: { preset: 'minimax' } }))
    const headers = await screen.findByTestId('outbound-identity-account-headers')
    expect(headers).toHaveTextContent('User-Agent'); expect(headers).toHaveTextContent('MiniMaxAgent')
    expect(screen.getByText(/versionlessHint/)).toBeVisible(); expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('renders the ZCode product declaration for Zhipu', async () => {
    vi.mocked(previewOutboundIdentity).mockResolvedValue({ ...resolved('zcode', { 'User-Agent': 'ZCode/3.16.2' }), user_agent: 'ZCode/3.16.2', originator: 'ZCode', version: '3.16.2', source: 'account' })
    render(view({ platform: 'zhipu', accountType: 'apikey', modelValue: { preset: 'zcode' } }))
    const headers = await screen.findByTestId('outbound-identity-account-headers')
    expect(headers).toHaveTextContent('ZCode/3.16.2'); expect(headers).not.toHaveTextContent('Originator')
    expect(screen.queryByText('versionlessHint')).toBeNull()
  })

  it('selects and clears DeepSeek language while preserving timezone', async () => {
    const props = { platform: 'deepseek', accountType: 'oauth', modelValue: { preset: 'deepseek' as const, timezone: 'Asia/Shanghai' } }
    const { rerender } = render(view(props))
    const language = await screen.findByRole('combobox', { name: 'language' })
    await userEvent.setup().click(language)
    const choices = screen.getAllByRole('option')
    expect(choices).toHaveLength(3)
    expect(choices.slice(1).map(option => option.textContent?.match(/\((zh-CN|en-US)\)$/)?.[1])).toEqual(['zh-CN', 'en-US'])
    await userEvent.setup().click(choices[2])
    expect(update).toHaveBeenLastCalledWith({ preset: 'deepseek', timezone: 'Asia/Shanghai', language: 'en-US' })
    rerender(view({ ...props, modelValue: { ...props.modelValue, language: 'en-US' } }))
    await choose(/admin.settings.outboundIdentity.inherit/, screen.getByRole('combobox', { name: 'language' }))
    expect(update).toHaveBeenLastCalledWith({ preset: 'deepseek', timezone: 'Asia/Shanghai' })
  })

  it('keeps the version control for a family that declares one', async () => {
    render(view({ platform: 'deepseek', accountType: 'apikey', modelValue: { preset: 'deepseek' } }))
    expect(await screen.findByRole('textbox', { name: 'admin.settings.outboundIdentity.version' })).toBeVisible()
    expect(screen.queryByText('versionlessHint')).toBeNull()
  })

  it('exposes only runtime declarations and renders the full Kimi Code block', async () => {
    const headers = { 'User-Agent': 'kimi-code-cli/2.2.0', 'X-Msh-Platform': 'kimi_code_cli', 'X-Msh-Version': '2.2.0', 'X-Msh-Device-Name': 'kimi-gateway', 'X-Msh-Device-Model': 'Linux 6.8.0-31-generic x64', 'X-Msh-Os-Version': '6.8.0-31-generic', 'X-Msh-Device-Id': '11111111-1111-4111-8111-111111111111' }
    vi.mocked(previewOutboundIdentity).mockResolvedValue({ ...resolved('kimi', headers), user_agent: headers['User-Agent'], originator: 'kimi-code-cli', source: 'account' })
    render(view({ platform: 'kimi', accountType: 'apikey', modelValue: { preset: 'kimi' } }))
    const preview = await screen.findByTestId('outbound-identity-account-headers')
    for (const name of ['User-Agent', 'X-Msh-Platform', 'X-Msh-Version', 'X-Msh-Device-Name', 'X-Msh-Device-Id']) expect(preview).toHaveTextContent(name)
    const runtime = screen.getByTestId('outbound-identity-account-runtime-headers')
    expect(within(runtime).getAllByRole('textbox').map(input => input.getAttribute('aria-label'))).toEqual(['X-Msh-Device-Name', 'X-Msh-Device-Id'])
    expect(within(runtime).getByRole('textbox', { name: 'X-Msh-Device-Name' })).toHaveAttribute('placeholder', 'kimi-gateway')
    fireEvent.input(within(runtime).getByRole('textbox', { name: 'X-Msh-Device-Name' }), { target: { value: 'kimi-gateway-2' } })
    expect(update).toHaveBeenLastCalledWith({ preset: 'kimi', headers: { 'X-Msh-Device-Name': 'kimi-gateway-2' } })
    fireEvent.input(within(runtime).getByRole('textbox', { name: 'X-Msh-Device-Name' }), { target: { value: '' } })
    expect(update).toHaveBeenLastCalledWith({ preset: 'kimi', headers: undefined })
  })

  it('does not offer runtime declarations when the account opts out of the native family', async () => {
    render(view({ platform: 'gemini', accountType: 'apikey', modelValue: { preset: 'codex' } }))
    await waitFor(() => expect(screen.getByTestId('outbound-identity-account-headers')).toBeVisible())
    expect(screen.queryByTestId('outbound-identity-account-runtime-headers')).toBeNull()
  })
})
