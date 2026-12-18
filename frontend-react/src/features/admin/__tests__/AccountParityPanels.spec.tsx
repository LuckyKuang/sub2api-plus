import type { ReactNode } from 'react'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account, GrokModelDiagnostics } from '@/types'
import { ClaudeResetCreditsCell } from '@/components/account/ClaudeResetCreditsCell'
import { GrokModelDiagnosticsPanel } from '../GrokModelDiagnosticsPanel'
import CodexImportDialog from '../CodexImportDialog'
import { setAdminSupportContext } from '@/utils/adminSupportContext'

const accountsAPI = vi.hoisted(() => ({ syncUpstreamModels: vi.fn(), refreshOpenAIToken: vi.fn(), create: vi.fn(), importCodexSession: vi.fn(), createOpenAICodexPAT: vi.fn() }))
const resetAPI = vi.hoisted(() => ({ getClaudeResetCredits: vi.fn(), redeemClaudeResetCredit: vi.fn() }))
vi.mock('@/api/admin/accounts', () => ({ default: accountsAPI }))
vi.mock('@/api/admin/claudeResetCredits', () => resetAPI)
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: vi.fn() }), { getState: () => ({ showToast: vi.fn() }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key, i18n: { language: 'en' } }) }))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{children}</QueryClientProvider>
}
const account = { id: 7, name: 'Claude', platform: 'anthropic', type: 'oauth' } as Account
const credits = { eligible: true, available_count: 1, credits: [{ label: 'Monthly', resets_left: 1, clears: ['seven_day'], redeemable: true, use_requires_limit: true, percent_used: {}, blocking: [] }], fetched_at: '2026-01-01T00:00:00Z' }

beforeEach(() => {
  vi.clearAllMocks(); setAdminSupportContext(null)
  resetAPI.getClaudeResetCredits.mockResolvedValue(credits)
  resetAPI.redeemClaudeResetCredit.mockResolvedValue({ outcome: 'reset', cleared: ['seven_day'], replayed: false })
  accountsAPI.syncUpstreamModels.mockRejectedValue(new Error('upstream unavailable'))
  accountsAPI.refreshOpenAIToken.mockResolvedValue({ access_token: 'access', refresh_token: 'refresh', email: 'person@example.com' })
  accountsAPI.create.mockResolvedValue(account)
})

// A failed confirmation retains the key for a retry. The count action is a
// read only, assistance disables both actions, and no reset precedes confirmation.
describe('account parity panels', () => {
  it('reuses one Claude reset idempotency key after an ambiguous transport failure', async () => {
    resetAPI.redeemClaudeResetCredit.mockRejectedValueOnce(new Error('connection lost'))
    const user = userEvent.setup()
    render(<ClaudeResetCreditsCell account={account} />, { wrapper })
    await user.click(screen.getByRole('button', { name: 'admin.accounts.claudeResetCredits.count' }))
    await user.click(await screen.findByRole('button', { name: 'admin.accounts.claudeResetCredits.reset' }))
    expect(resetAPI.redeemClaudeResetCredit).not.toHaveBeenCalled()
    await user.click(within(await screen.findByRole('dialog', { name: 'admin.accounts.claudeResetCredits.confirmTitle' })).getByRole('button', { name: 'admin.accounts.claudeResetCredits.reset' }))
    await screen.findByText(/connection lost/i)
    await user.click(screen.getByRole('button', { name: 'admin.accounts.claudeResetCredits.reset' }))
    await user.click(within(await screen.findByRole('dialog', { name: 'admin.accounts.claudeResetCredits.confirmTitle' })).getByRole('button', { name: 'admin.accounts.claudeResetCredits.reset' }))
    await waitFor(() => expect(resetAPI.redeemClaudeResetCredit).toHaveBeenCalledTimes(2))
    expect(resetAPI.redeemClaudeResetCredit.mock.calls[0][1]).toBe(resetAPI.redeemClaudeResetCredit.mock.calls[1][1])
  })

  it('locks Claude reset actions in read-only assistance mode', async () => {
    setAdminSupportContext({ userId: 2, actorId: 99 })
    render(<ClaudeResetCreditsCell account={account} />, { wrapper })
    expect(screen.getByRole('button', { name: 'admin.accounts.claudeResetCredits.count' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'admin.accounts.claudeResetCredits.reset' })).toBeDisabled()
    expect(resetAPI.getClaudeResetCredits).not.toHaveBeenCalled()
  })

  it('keeps the previous Grok catalog visible and labels it historical after refresh failure', async () => {
    const diagnostics: GrokModelDiagnostics = { state: 'stale', endpoint: 'https://grok.example/models', fetched_at: '2026-01-01T00:00:00Z', models: ['grok-old'], mappings: [] }
    const user = userEvent.setup()
    render(<GrokModelDiagnosticsPanel account={{ id: 7 }} diagnostics={diagnostics} />, { wrapper })
    expect(screen.getByText(/Stale historical catalog/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Sync saved configuration/i }))
    expect(await screen.findByText(/previous valid catalog is still shown/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Show diagnostics/i }))
    expect(screen.getByText('grok-old')).toBeInTheDocument()
    expect(screen.getByText('Historical models')).toBeInTheDocument()
  })

  it('reports partial mobile refresh-token import success without discarding failed tokens', async () => {
    accountsAPI.refreshOpenAIToken.mockResolvedValueOnce({ access_token: 'one' }).mockRejectedValueOnce(new Error('bad token'))
    const user = userEvent.setup()
    render(<CodexImportDialog open onClose={() => undefined} onImported={() => undefined} groups={[]} proxies={[]} />, { wrapper })
    await user.click(screen.getByRole('button', { name: 'Codex session' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Import method' })).getByRole('button', { name: 'Mobile RT' }))
    await user.type(screen.getByLabelText('Mobile refresh tokens'), 'first-token\nsecond-token')
    await user.click(screen.getByRole('button', { name: 'Import' }))
    const result = await screen.findByRole('heading', { name: 'Import result' })
    await waitFor(() => expect(result.parentElement).toHaveTextContent(/"failed": 1/))
    expect(result.parentElement).toHaveTextContent(/bad token/)
    expect(accountsAPI.create).toHaveBeenCalledTimes(1)
  })

  it('drops a late Grok sync response after the assistance target changes', async () => {
    let resolveSync!: (value: { grok_model_diagnostics: GrokModelDiagnostics }) => void
    accountsAPI.syncUpstreamModels.mockReturnValue(new Promise(resolve => { resolveSync = resolve }))
    const user = userEvent.setup()
    render(<GrokModelDiagnosticsPanel account={{ id: 7 }} diagnostics={null} />, { wrapper })
    await user.click(screen.getByRole('button', { name: /Sync saved configuration/i }))
    await act(async () => {
      setAdminSupportContext({ userId: 2, actorId: 99 })
      resolveSync({ grok_model_diagnostics: { state: 'fresh', models: ['late-model'], mappings: [] } })
      await Promise.resolve()
    })
    await waitFor(() => expect(screen.queryByText('late-model')).not.toBeInTheDocument())
    setAdminSupportContext(null)
  })
})
