import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import accountsAPI from '@/api/admin/accounts'
import type { Account, AccountUsageInfo } from '@/types'
import AccountUsageCell from '../AccountUsageCell'

const { queryQuota } = vi.hoisted(() => ({ queryQuota: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key }) }))
vi.mock('@/api/admin/accounts', () => ({ default: { getUsage: vi.fn() } }))
vi.mock('@/api/admin/grok', () => ({ default: { queryQuota } }))
vi.mock('../ClaudeResetCreditsCell', () => ({ ClaudeResetCreditsCell: ({ onRedeemed }: { onRedeemed: () => void }) => <button onClick={onRedeemed}>Redeemed</button> }))
vi.mock('../OpenAIQuotaResetCell', () => ({ OpenAIQuotaResetCell: ({ account, onAccountUpdated }: { account: Account; onAccountUpdated: (account: Account) => void }) => <button data-testid="quota-reset-result" onClick={() => onAccountUpdated({ ...account, updated_at: '2026-03-07T10:01:00Z' })}>reset</button> }))
vi.mock('../AccountQuotaInfo', () => ({ AccountQuotaInfo: () => null }))
vi.mock('../HelpTooltip', () => ({ HelpTooltip: ({ children }: { children?: ReactNode }) => <div data-testid="help-tooltip">{children}</div> }))
vi.mock('../CNProviderQuotaCell', () => ({ CNProviderQuotaCell: () => <div data-testid="cn-quota-cell" /> }))
vi.mock('../CNProviderBalanceCell', () => ({ CNProviderBalanceCell: () => <div data-testid="cn-balance-cell" /> }))
vi.mock('../OllamaCloudUsageCell', () => ({ OllamaCloudUsageCell: ({ account, onUpdated }: { account: Account; onUpdated: (usage: NonNullable<Account['ollama_cloud_usage']>) => void }) => <button data-testid="embedded-ollama" onClick={() => onUpdated({ ...account.ollama_cloud_usage!, auto_refresh_enabled: false })}>ollama</button> }))
vi.mock('../UsageProgressBar', () => ({ UsageProgressBar: ({ label, utilization, resetsAt, windowStats, estimatedTotalCost, remainingCapacity, color }: { label: string; utilization: number; resetsAt?: string | null; windowStats?: { tokens: number }; estimatedTotalCost?: number | null; remainingCapacity?: boolean; color?: string }) => <div data-testid="bar" data-label={label} data-utilization={utilization} data-resets-at={resetsAt ?? ''} data-estimate={estimatedTotalCost ?? 'none'} data-remaining={String(!!remainingCapacity)} data-tokens={windowStats?.tokens ?? 'none'} data-color={color ?? ''}>{label}|{estimatedTotalCost ?? 'none'}</div> }))

const getUsage = vi.mocked(accountsAPI.getUsage)
const makeAccount = (overrides: Partial<Account> = {}): Account => ({ id: 1, name: 'account', platform: 'antigravity', type: 'oauth', proxy_id: null, concurrency: 1, priority: 1, status: 'active', error_message: null, last_used_at: null, expires_at: null, auto_pause_on_expired: true, created_at: '2026-03-15T00:00:00Z', updated_at: '2026-03-15T00:00:00Z', schedulable: true, rate_limited_at: null, rate_limit_reset_at: null, overload_until: null, temp_unschedulable_until: null, temp_unschedulable_reason: null, session_window_start: null, session_window_end: null, session_window_status: null, ...overrides } as Account)
const grok = (id = 4400) => makeAccount({ id, platform: 'grok', type: 'oauth', extra: {} })
const ollama = (id: number, eligible = true): NonNullable<Account['ollama_cloud_usage']> => ({ account_id: id, eligible, configured: true, auto_refresh_enabled: true, encryption_key_configured: true, snapshot: { status: 'ok', last_attempt_at: '2026-07-23T00:00:00Z', next_refresh_at: '2026-07-23T01:00:00Z', data: { five_hour: { used_percent: 12 }, seven_day: { used_percent: 34 } } } })
const bars = () => screen.queryAllByTestId('bar')
const bar = (label: string) => screen.getAllByTestId('bar').find(item => item.dataset.label === label)!
const local = (tokens: number, requests = 5) => ({ requests, tokens, cost: 0, standard_cost: 0, user_cost: 0 })
const stats = { requests: 56, tokens: 5_715_898, cost: 2.6253228, user_cost: 0.003426 }

beforeEach(() => { getUsage.mockReset(); queryQuota.mockReset(); vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })) })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('AccountUsageCell provider branch parity', () => {
  it.each([['access_token_expired', false, 'accessTokenExpired'], ['unauthenticated', false, 'usageAuthenticationFailed'], ['unauthenticated', true, 'needsReauth']] as const)('labels Antigravity usage error %s (reauth %s)', async (errorCode, needsReauth, label) => {
    getUsage.mockResolvedValue({ error_code: errorCode, error: 'quota unavailable', needs_reauth: needsReauth })
    render(<AccountUsageCell account={makeAccount({ id: 6403 })} />)
    expect(await screen.findByText(`admin.accounts.${label}`)).toBeVisible()
    expect(document.body.textContent?.includes('admin.accounts.needsReauth')).toBe(needsReauth)
  })

  it('shows Antigravity local usage and separate account/user costs when upstream fails', async () => {
    getUsage.mockRejectedValue(new Error('upstream quota unavailable'))
    render(<AccountUsageCell account={makeAccount({ id: 6401 })} todayStats={stats} />)
    expect(await screen.findByText(/56 req/)).toBeVisible()
    expect(screen.getByTitle('usage.accountBilled')).toHaveTextContent('A $2.63')
    expect(screen.getByTitle('usage.userBilled')).toHaveTextContent('U $0.00')
  })

  it('shows forbidden verification links and copies only a provided validation URL', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    getUsage.mockResolvedValue({ is_forbidden: true, forbidden_type: 'validation', validation_url: 'https://verify.example/account' })
    const view = render(<AccountUsageCell account={makeAccount({ id: 6401 })} />)
    expect(await screen.findByText('admin.accounts.forbiddenValidation')).toBeVisible()
    expect(screen.getByTitle('admin.accounts.openVerification')).toHaveAttribute('href', 'https://verify.example/account')
    fireEvent.click(screen.getByTitle('admin.accounts.copyLink'))
    await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith('https://verify.example/account'))
    expect(document.body).toHaveTextContent('admin.accounts.linkCopied')
    getUsage.mockResolvedValueOnce({ is_forbidden: true, forbidden_type: 'violation' })
    view.rerender(<AccountUsageCell account={makeAccount({ id: 6402 })} />)
    await waitFor(() => expect(document.body).toHaveTextContent('admin.accounts.forbiddenViolation'))
    expect(screen.queryByTitle('admin.accounts.copyLink')).toBeNull()
    Reflect.deleteProperty(navigator, 'clipboard')
  })

  it.each(['kimi', 'zhipu', 'deepseek', 'minimax', 'stepfun'] as const)('renders Ollama usage and skips CN cells for eligible %s API keys', async platform => {
    render(<AccountUsageCell account={makeAccount({ id: 9002, platform, type: 'apikey', credentials: { account_mode: 'coding' }, ollama_cloud_usage: ollama(9002) })} />)
    expect(screen.getByTestId('embedded-ollama')).toBeVisible()
    expect(screen.queryByTestId('cn-quota-cell')).toBeNull(); expect(screen.queryByTestId('cn-balance-cell')).toBeNull()
    expect(getUsage).not.toHaveBeenCalled()
  })

  it.each(['payg', 'coding'] as const)('shows only configured local quota for StepFun %s API key', mode => {
    render(<AccountUsageCell account={makeAccount({ platform: 'stepfun', type: 'apikey', credentials: { account_mode: mode }, quota_daily_limit: 8, quota_daily_used: 2, quota_limit: 10, quota_used: 6 })} />)
    expect(screen.getByText(mode === 'coding' ? 'admin.accounts.cnProviders.stepfun.usageNotConfigured' : 'admin.accounts.cnProviders.stepfun.apiKeyUsageUnsupported')).toBeVisible()
    expect(screen.getByText('admin.accounts.cnProviders.stepfun.localQuota')).toBeVisible()
    expect(bar('1d').dataset.utilization).toBe('25'); expect(bar('total').dataset.utilization).toBe('60')
    expect(screen.queryByTestId('cn-quota-cell')).toBeNull()
  })

  it('labels a StepFun key without local quota and omits bars', () => {
    render(<AccountUsageCell account={makeAccount({ platform: 'stepfun', type: 'apikey', credentials: { account_mode: 'payg' } })} />)
    expect(screen.getByText('admin.accounts.cnProviders.stepfun.apiKeyUsageUnsupported')).toBeVisible()
    expect(screen.queryByText('admin.accounts.cnProviders.stepfun.localQuota')).toBeNull(); expect(bars()).toHaveLength(0)
  })

  it('forwards Ollama updates through account-updated for CN platforms', () => {
    const updated = vi.fn()
    render(<AccountUsageCell account={makeAccount({ id: 9003, platform: 'kimi', type: 'apikey', credentials: { account_mode: 'coding' }, ollama_cloud_usage: ollama(9003) })} onAccountUpdated={updated} />)
    fireEvent.click(screen.getByTestId('embedded-ollama'))
    expect(updated).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 9003, ollama_cloud_usage: expect.objectContaining({ auto_refresh_enabled: false }) }))
  })

  it.each([undefined, { ...ollama(9004), eligible: false }])('keeps CN cells for ordinary Kimi API keys (%j)', usage => {
    render(<AccountUsageCell account={makeAccount({ id: 9004, platform: 'kimi', type: 'apikey', credentials: { account_mode: 'coding' }, ollama_cloud_usage: usage })} />)
    expect(screen.getByTestId('cn-quota-cell')).toBeVisible(); expect(screen.getByTestId('cn-balance-cell')).toBeVisible()
    expect(screen.queryByTestId('embedded-ollama')).toBeNull()
  })

  it('renders eligible Ollama Cloud API keys without requesting generic usage', () => {
    render(<AccountUsageCell account={makeAccount({ id: 9100, platform: 'ollama_cloud', type: 'apikey', ollama_cloud_usage: ollama(9100) })} />)
    expect(screen.getByTestId('embedded-ollama')).toBeVisible()
    expect(screen.queryByTestId('cn-quota-cell')).toBeNull(); expect(screen.queryByTestId('cn-balance-cell')).toBeNull()
    expect(getUsage).not.toHaveBeenCalled()
  })

  it('renders eligible Ollama Cloud state and forwards query updates', () => {
    const updated = vi.fn()
    render(<AccountUsageCell account={makeAccount({ id: 9001, platform: 'openai', type: 'apikey', ollama_cloud_usage: ollama(9001) })} onAccountUpdated={updated} />)
    expect(screen.getByTestId('embedded-ollama')).toBeVisible()
    expect(getUsage).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('embedded-ollama'))
    expect(updated).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 9001, ollama_cloud_usage: expect.objectContaining({ auto_refresh_enabled: false }) }))
  })

  it('renders a placeholder for Ollama Cloud API keys without usage state', () => {
    render(<AccountUsageCell account={makeAccount({ id: 9101, platform: 'ollama_cloud', type: 'apikey' })} />)
    expect(screen.queryByTestId('embedded-ollama')).toBeNull()
    expect(screen.queryByTestId('cn-quota-cell')).toBeNull(); expect(screen.queryByTestId('cn-balance-cell')).toBeNull()
    expect(screen.getByText('-')).toBeVisible()
    expect(getUsage).not.toHaveBeenCalled()
  })

  it('renders OllamaCloudUsageCell for ineligible Ollama Cloud API keys to show the reason', () => {
    render(<AccountUsageCell account={makeAccount({ id: 9102, platform: 'ollama_cloud', type: 'apikey', ollama_cloud_usage: { ...ollama(9102, false), eligible_reason: 'unsupported_base_url' } as NonNullable<Account['ollama_cloud_usage']> })} />)
    expect(screen.getByTestId('embedded-ollama')).toBeVisible()
    expect(getUsage).not.toHaveBeenCalled()
  })

  it('renders Command Code quota and balance cells', () => {
    render(<AccountUsageCell account={makeAccount({ id: 9103, platform: 'command_code', type: 'apikey', credentials: { api_key: 'user_test_key', account_mode: 'payg' } })} />)
    expect(screen.getByTestId('cn-quota-cell')).toBeVisible(); expect(screen.getByTestId('cn-balance-cell')).toBeVisible()
  })

  it('shows placeholder for custom Command Code endpoints without a balance endpoint', () => {
    render(<AccountUsageCell account={makeAccount({ id: 9105, platform: 'command_code', type: 'apikey', credentials: { api_key: 'user_test_key', account_mode: 'payg', base_url: 'https://relay.example.com/v1' } })} />)
    expect(screen.getByTitle('admin.accounts.cnProviders.noBalanceEndpoint')).toBeVisible()
  })

  it('renders ClinePass window and credit balance cells', () => {
    render(<AccountUsageCell account={makeAccount({ id: 9104, platform: 'cline', type: 'apikey', credentials: { api_key: 'sk-cline' } })} />)
    expect(screen.getByTestId('cn-quota-cell')).toBeVisible(); expect(screen.getByTestId('cn-balance-cell')).toBeVisible()
  })

  it('aggregates Antigravity old and new image model usage', async () => {
    getUsage.mockResolvedValue({ antigravity_quota: { 'gemini-2.5-flash-image': { utilization: 45, reset_time: '2026-03-01T11:00:00Z' }, 'gemini-3.1-flash-image': { utilization: 20, reset_time: '2026-03-01T10:00:00Z' }, 'gemini-3-pro-image': { utilization: 70, reset_time: '2026-03-01T09:00:00Z' } } })
    render(<AccountUsageCell account={makeAccount({ id: 1001, platform: 'antigravity', type: 'oauth', extra: {} })} />)
    await waitFor(() => expect(bar('admin.accounts.usageWindow.gemini3Image').dataset.utilization).toBe('70'))
    expect(bar('admin.accounts.usageWindow.gemini3Image').dataset.resetsAt).toBe('2026-03-01T09:00:00Z')
  })

  it('shows each Antigravity quota group 5-hour and weekly window', async () => {
    getUsage.mockResolvedValue({ antigravity_quota: { 'gemini-3-flash': { utilization: 99, reset_time: '2026-11-11T15:52:48Z' } }, antigravity_quota_groups: [
      { key: 'gemini', name: 'Gemini Models', windows: [{ window: '5h', utilization: 60, resets_at: '2026-11-04T20:52:48Z' }, { window: 'weekly', utilization: 25, resets_at: '2026-11-11T15:52:48Z' }] },
      { key: '3p', name: 'Claude and GPT models', windows: [{ window: '5h', utilization: 0, resets_at: null }, { window: 'weekly', utilization: 10, resets_at: '2026-11-11T15:52:48Z' }] },
      { key: 'gemini-argon-wtu', name: 'Gemini 4 Argon', windows: [{ window: 'weekly', utilization: 20, resets_at: '2026-11-11T17:11:15Z' }] },
    ] })
    render(<AccountUsageCell account={makeAccount({ id: 1003, platform: 'antigravity', type: 'oauth', extra: {} })} />)
    await waitFor(() => expect(bars()).toHaveLength(5))
    expect(bars().map(item => [item.dataset.label, item.dataset.utilization, item.dataset.resetsAt])).toEqual([
      ['admin.accounts.usageWindow.antigravityGemini5h', '60', '2026-11-04T20:52:48Z'], ['admin.accounts.usageWindow.antigravityGeminiWeekly', '25', '2026-11-11T15:52:48Z'],
      ['admin.accounts.usageWindow.antigravityOther5h', '0', ''], ['admin.accounts.usageWindow.antigravityOtherWeekly', '10', '2026-11-11T15:52:48Z'],
      ['admin.accounts.usageWindow.antigravityArgonWeekly', '20', '2026-11-11T17:11:15Z'],
    ])
    expect(screen.queryByText(/gemini3Flash/)).toBeNull()
  })

  it('refreshes Antigravity past the server cache on active query', async () => {
    getUsage.mockResolvedValueOnce({ antigravity_quota_groups: [{ key: '3p', name: 'Claude and GPT models', windows: [{ window: 'weekly', utilization: 100, resets_at: '2026-11-12T03:39:37Z' }] }] })
      .mockResolvedValueOnce({ antigravity_quota_groups: [{ key: '3p', name: 'Claude and GPT models', windows: [{ window: 'weekly', utilization: 0, resets_at: '2026-11-14T21:22:49Z' }] }] })
    render(<AccountUsageCell account={makeAccount({ id: 1006, platform: 'antigravity', type: 'oauth', extra: {} })} />)
    await waitFor(() => expect(bar('admin.accounts.usageWindow.antigravityOtherWeekly').dataset.utilization).toBe('100'))
    fireEvent.click(screen.getByTestId('antigravity-active-query'))
    await waitFor(() => expect(bar('admin.accounts.usageWindow.antigravityOtherWeekly').dataset.utilization).toBe('0'))
    expect(getUsage).toHaveBeenLastCalledWith(1006, 'active', true)
    expect(bar('admin.accounts.usageWindow.antigravityOtherWeekly').dataset.resetsAt).toBe('2026-11-14T21:22:49Z')
  })

  it('shows Antigravity AI Credits balance', async () => {
    getUsage.mockResolvedValue({ ai_credits: [{ credit_type: 'GOOGLE_ONE_AI', amount: 25, minimum_balance: 5 }] })
    render(<AccountUsageCell account={makeAccount({ id: 1002, platform: 'antigravity', type: 'oauth', extra: {} })} />)
    expect(await screen.findByText(/admin.accounts.aiCreditsBalance/)).toBeVisible(); expect(document.body).toHaveTextContent('25')
  })

  it('shows Vertex today stats without Gemini quota policy or generic usage', () => {
    render(<AccountUsageCell account={makeAccount({ id: 4001, platform: 'gemini', type: 'service_account', credentials: { tier_id: 'vertex', project_id: 'vertex-proj', client_email: 'svc@vertex-proj.iam.gserviceaccount.com', location: 'global' }, extra: {} })} todayStats={{ requests: 0, tokens: 0, cost: 0, standard_cost: 0, user_cost: 0 }} />)
    expect(screen.getByText('0 req')).toBeVisible(); expect(screen.getByTitle('usage.accountBilled')).toHaveTextContent('A $0.00')
    expect(screen.getByTitle('usage.userBilled')).toHaveTextContent('U $0.00'); expect(document.body).toHaveTextContent('vertex')
    expect(document.body).not.toHaveTextContent('admin.accounts.gemini.quotaPolicy.title'); expect(document.body).not.toHaveTextContent('admin.accounts.gemini.rateLimit.unlimited')
    expect(getUsage).not.toHaveBeenCalled()
  })

  it('omits Vertex quota bars without a configured limit', () => {
    render(<AccountUsageCell account={makeAccount({ id: 4011, platform: 'gemini', type: 'service_account', credentials: { tier_id: 'vertex', project_id: 'vertex-proj', location: 'global' }, extra: {} })} todayStats={{ requests: 3, tokens: 1200, cost: 0.42, standard_cost: 0.42, user_cost: 0.5 }} />)
    expect(screen.getByTitle('usage.accountBilled')).toHaveTextContent('A $0.42'); expect(bars()).toHaveLength(0); expect(getUsage).not.toHaveBeenCalled()
  })

  it('shows Vertex quota bars when limits are configured', () => {
    render(<AccountUsageCell account={makeAccount({ id: 4012, platform: 'gemini', type: 'service_account', credentials: { tier_id: 'vertex', project_id: 'vertex-proj', location: 'global' }, extra: { quota_daily_start: new Date().toISOString() }, quota_used: 123.456, quota_limit: 500, quota_daily_limit: 50, quota_daily_used: 12.5 })} />)
    expect(bars().map(item => item.dataset.label)).toEqual(['1d', 'total']); expect(getUsage).not.toHaveBeenCalled()
  })

  it('renders third-party Gemini API keys as ordinary key usage without Gemini badges', () => {
    render(<AccountUsageCell account={makeAccount({ id: 4002, platform: 'gemini', type: 'apikey', credentials: { base_url: 'https://relay.example.com/gemini', api_key: 'sk-relay', tier_id: 'aistudio_free' }, extra: {}, quota_daily_limit: 10, quota_daily_used: 2.5 })} todayStats={{ requests: 123, tokens: 2_300_000, cost: 1.79, standard_cost: 1.79, user_cost: 0 }} />)
    expect(screen.getByText('123 req')).toBeVisible(); expect(screen.getByTitle('usage.accountBilled')).toHaveTextContent('A $1.79'); expect(screen.getByTitle('usage.userBilled')).toHaveTextContent('U $0.00')
    expect(bars().map(item => item.dataset.label)).toEqual(['1d'])
    for (const value of ['api key', 'ai studio', 'free', 'relay.example.com', 'admin.accounts.gemini.quotaPolicy.title', 'admin.accounts.gemini.quotaPolicy.simulatedNote', 'admin.accounts.gemini.rateLimit.unlimited']) expect(document.body).not.toHaveTextContent(value)
    expect(getUsage).not.toHaveBeenCalled()
  })

  it('retains AI Studio tier and simulated quota for official Gemini API keys', async () => {
    getUsage.mockResolvedValue({ gemini_pro_daily: { utilization: 20, resets_at: '2026-10-11T07:00:00Z', remaining_seconds: 3600 } })
    render(<AccountUsageCell account={makeAccount({ id: 4003, platform: 'gemini', type: 'apikey', credentials: { base_url: 'https://generativelanguage.googleapis.com', api_key: 'AIza-official', tier_id: 'aistudio_paid' }, extra: {} })} />)
    expect(await screen.findByText('ai studio paid')).toBeVisible()
    expect(document.body).toHaveTextContent('admin.accounts.gemini.quotaPolicy.simulatedNote')
    expect(getUsage).toHaveBeenCalledWith(4003)
  })

  it.each(['oauth', 'setup-token'] as const)('estimates Claude %s 5h and 7d totals without mixing model-specific costs', async type => {
    getUsage.mockResolvedValue({ five_hour: { utilization: 25, resets_at: null, remaining_seconds: 0, window_stats: { requests: 1, tokens: 100, cost: 2, user_cost: 20 } }, seven_day: { utilization: 40, resets_at: null, remaining_seconds: 0, window_stats: { requests: 2, tokens: 200, cost: 12, user_cost: 120 } }, seven_day_sonnet: { utilization: 50, resets_at: null, remaining_seconds: 0 }, seven_day_fable: { utilization: 60, resets_at: null, remaining_seconds: 0 } })
    render(<AccountUsageCell account={makeAccount({ id: type === 'oauth' ? 6761 : 6762, platform: 'anthropic', type })} />)
    await waitFor(() => expect(bar('5h').dataset.estimate).toBe('8'))
    expect(bar('7d').dataset.estimate).toBe('30'); expect(bar('7d S').dataset.estimate).toBe('none'); expect(bar('7d F').dataset.estimate).toBe('none')
  })

  it.each([
    { utilization: 0, cost: 12 }, { utilization: -1, cost: 12 }, { utilization: Number.NaN, cost: 12 }, { utilization: Number.POSITIVE_INFINITY, cost: 12 },
    { utilization: 40, cost: 0 }, { utilization: 40, cost: -1 }, { utilization: 40, cost: Number.POSITIVE_INFINITY }, { utilization: 40, cost: undefined }, { utilization: undefined, cost: 12 },
  ])('hides Claude estimates for invalid utilization or cost (%j)', async input => {
    const window = { ...input, resets_at: null, remaining_seconds: 0, window_stats: { requests: 1, tokens: 100, cost: input.cost } }
    getUsage.mockResolvedValue({ five_hour: window, seven_day: window })
    render(<AccountUsageCell account={makeAccount({ id: 6763, platform: 'anthropic', type: 'setup-token' })} />)
    await waitFor(() => expect(bar('5h').dataset.estimate).toBe('none'))
    expect(bar('7d').dataset.estimate).toBe('none'); expect(document.body.textContent ?? '').not.toMatch(/Infinity|NaN/)
  })

  it('computes an estimated total only for the OpenAI OAuth 7d window', async () => {
    getUsage.mockResolvedValue({ five_hour: { utilization: 25, resets_at: null, remaining_seconds: 0, window_stats: { requests: 1, tokens: 100, cost: 2 } }, seven_day: { utilization: 40, resets_at: null, remaining_seconds: 0, window_stats: { requests: 2, tokens: 200, cost: 12 } } })
    render(<AccountUsageCell account={makeAccount({ id: 6752, platform: 'openai', type: 'oauth' })} />)
    await waitFor(() => expect(bar('5h').dataset.estimate).toBe('none'))
    expect(bar('7d').dataset.estimate).toBe('30')
  })

  it.each([{ id: 6801, utilization: 0, cost: 12 }, { id: 6802, utilization: -1, cost: 12 }, { id: 6803, utilization: Number.NaN, cost: 12 }, { id: 6804, utilization: 40, cost: 0 }, { id: 6805, utilization: 40, cost: Number.POSITIVE_INFINITY }])('omits OpenAI 7d estimate for invalid input (%j)', async input => {
    getUsage.mockResolvedValue({ seven_day: { utilization: input.utilization, resets_at: null, remaining_seconds: 0, window_stats: { requests: 1, tokens: 100, cost: input.cost } } })
    render(<AccountUsageCell account={makeAccount({ id: input.id, platform: 'openai', type: 'oauth' })} />)
    await waitFor(() => expect(bar('7d').dataset.estimate).toBe('none'))
    expect(document.body.textContent ?? '').not.toMatch(/Infinity|NaN/)
  })

  it('renders Anthropic 7d F (Fable) alongside 7d S', async () => {
    getUsage.mockResolvedValue({ five_hour: { utilization: 41, resets_at: null, remaining_seconds: 0 }, seven_day: { utilization: 56, resets_at: null, remaining_seconds: 0 }, seven_day_sonnet: { utilization: 30, resets_at: null, remaining_seconds: 0 }, seven_day_fable: { utilization: 100, resets_at: null, remaining_seconds: 0 } })
    render(<AccountUsageCell account={makeAccount({ id: 3001, platform: 'anthropic', type: 'oauth', extra: {} })} />)
    await waitFor(() => expect(bar('5h').dataset.utilization).toBe('41'))
    expect(bar('7d').dataset.utilization).toBe('56'); expect(bar('7d S').dataset.utilization).toBe('30'); expect(bar('7d F').dataset.utilization).toBe('100')
  })

  it('omits Anthropic 7d F when Fable data is absent', async () => {
    getUsage.mockResolvedValue({ five_hour: { utilization: 41, resets_at: null, remaining_seconds: 0 }, seven_day: { utilization: 56, resets_at: null, remaining_seconds: 0 } })
    render(<AccountUsageCell account={makeAccount({ id: 3002, platform: 'anthropic', type: 'oauth', extra: {} })} />)
    await waitFor(() => expect(bar('5h').dataset.utilization).toBe('41'))
    expect(bar('7d').dataset.utilization).toBe('56'); expect(screen.queryByText('7d S')).toBeNull(); expect(screen.queryByText('7d F')).toBeNull()
  })
})

describe('AccountUsageCell OpenAI snapshot parity', () => {
  const usage = { five_hour: { utilization: 15, resets_at: '2099-03-08T12:00:00Z', remaining_seconds: 3600, window_stats: { requests: 3, tokens: 300, cost: 0.03, standard_cost: 0.03, user_cost: 0.03 } }, seven_day: { utilization: 77, resets_at: '2099-03-13T12:00:00Z', remaining_seconds: 3600, window_stats: { requests: 3, tokens: 300, cost: 0.03, standard_cost: 0.03, user_cost: 0.03 } } }
  it.each([true, false])('requests and renders usage API data with an existing Codex snapshot=%s', async existing => {
    getUsage.mockResolvedValue(usage)
    render(<AccountUsageCell account={makeAccount({ id: existing ? 2001 : 2000, platform: 'openai', type: 'oauth', extra: existing ? { codex_usage_updated_at: '2099-03-07T10:00:00Z', codex_5h_used_percent: 12, codex_7d_used_percent: 34 } : { codex_usage_updated_at: '2026-03-07T00:00:00Z', codex_5h_used_percent: 12, codex_7d_used_percent: 34 } })} />)
    await waitFor(() => expect(bar('5h').dataset.utilization).toBe('15'))
    expect(getUsage).toHaveBeenCalledWith(existing ? 2001 : 2000)
    expect(bar('5h').dataset.tokens).toBe('300'); expect(bar('7d').dataset.utilization).toBe('77'); expect(bar('7d').dataset.tokens).toBe('300')
  })

  it('falls back to usage windows when no Codex snapshot exists', async () => {
    getUsage.mockResolvedValue({ five_hour: { utilization: 0, resets_at: null, remaining_seconds: 0, window_stats: { requests: 2, tokens: 27700, cost: 0.06, standard_cost: 0.06, user_cost: 0.06 } }, seven_day: { utilization: 0, resets_at: null, remaining_seconds: 0, window_stats: { requests: 2, tokens: 27700, cost: 0.06, standard_cost: 0.06, user_cost: 0.06 } } })
    render(<AccountUsageCell account={makeAccount({ id: 2002, platform: 'openai', type: 'oauth', extra: {} })} />)
    await waitFor(() => expect(bar('5h').dataset.tokens).toBe('27700'))
    expect(bar('7d').dataset.utilization).toBe('0'); expect(getUsage).toHaveBeenCalledWith(2002)
  })

  it('reloads usage when row data changes but no Codex snapshot exists', async () => {
    getUsage.mockResolvedValueOnce({ five_hour: { utilization: 0, resets_at: null, remaining_seconds: 0, window_stats: { requests: 1, tokens: 100, cost: 0.01, standard_cost: 0.01, user_cost: 0.01 } }, seven_day: null })
      .mockResolvedValueOnce({ five_hour: { utilization: 0, resets_at: null, remaining_seconds: 0, window_stats: { requests: 2, tokens: 200, cost: 0.02, standard_cost: 0.02, user_cost: 0.02 } }, seven_day: null })
    const account = makeAccount({ id: 2003, platform: 'openai', type: 'oauth', updated_at: '2026-03-07T10:00:00Z', extra: {} })
    const view = render(<AccountUsageCell account={account} />)
    await waitFor(() => expect(bar('5h').dataset.tokens).toBe('100')); expect(getUsage).toHaveBeenCalledOnce()
    view.rerender(<AccountUsageCell account={{ ...account, updated_at: '2026-03-07T10:01:00Z' }} />)
    await waitFor(() => expect(bar('5h').dataset.tokens).toBe('200')); expect(getUsage).toHaveBeenCalledTimes(2)
  })

  it('reloads usage after a reset response updates the account row', async () => {
    getUsage.mockResolvedValue({ five_hour: { utilization: 0, resets_at: null, remaining_seconds: 0 }, seven_day: null })
    const account = makeAccount({ id: 2004, platform: 'openai', type: 'oauth', updated_at: '2026-03-07T10:00:00Z', extra: {} })
    const updated = vi.fn()
    const view = render(<AccountUsageCell account={account} onAccountUpdated={updated} />)
    await waitFor(() => expect(getUsage).toHaveBeenCalledOnce())
    fireEvent.click(screen.getByTestId('quota-reset-result'))
    expect(updated).toHaveBeenCalledWith(expect.objectContaining({ updated_at: '2026-03-07T10:01:00Z' }))
    view.rerender(<AccountUsageCell account={updated.mock.calls[0][0]} />)
    await waitFor(() => expect(getUsage).toHaveBeenCalledTimes(2))
  })

  it('reloads usage on a manual refresh signal even with an existing Codex snapshot', async () => {
    getUsage.mockResolvedValue(usage)
    const account = makeAccount({ id: 2010, platform: 'openai', type: 'oauth', extra: { codex_usage_updated_at: '2099-03-07T10:00:00Z', codex_5h_used_percent: 12, codex_7d_used_percent: 34 } })
    const view = render(<AccountUsageCell account={account} manualRefreshToken={0} />)
    await waitFor(() => expect(bar('5h').dataset.utilization).toBe('15')); expect(getUsage).toHaveBeenCalledOnce()
    view.rerender(<AccountUsageCell account={account} manualRefreshToken={1} />)
    await waitFor(() => expect(getUsage).toHaveBeenCalledTimes(2))
    expect(getUsage).toHaveBeenLastCalledWith(2010); expect(bar('5h').dataset.utilization).toBe('15')
  })

  it('renders usage API limit data when the OAuth account is already rate limited', async () => {
    getUsage.mockResolvedValue({ five_hour: { utilization: 100, resets_at: '2026-03-07T12:00:00Z', remaining_seconds: 3600, window_stats: { requests: 211, tokens: 106_540_000, cost: 38.13, standard_cost: 38.13, user_cost: 38.13 } }, seven_day: { utilization: 100, resets_at: '2026-03-13T12:00:00Z', remaining_seconds: 3600, window_stats: { requests: 211, tokens: 106_540_000, cost: 38.13, standard_cost: 38.13, user_cost: 38.13 } } })
    render(<AccountUsageCell account={makeAccount({ id: 2004, platform: 'openai', type: 'oauth', rate_limit_reset_at: '2099-03-07T12:00:00Z', extra: { codex_5h_used_percent: 0, codex_7d_used_percent: 0 } })} />)
    await waitFor(() => expect(bar('5h').dataset.utilization).toBe('100'))
    expect(bar('5h').dataset.tokens).toBe('106540000'); expect(bar('7d').dataset.utilization).toBe('100'); expect(bar('7d').dataset.tokens).toBe('106540000')
  })
})

describe('AccountUsageCell Grok quota parity', () => {
  it('shows observed header quotas when billing has no usable allowance', async () => {
    getUsage.mockResolvedValue({ subscription_tier: 'supergrok', grok_billing: { period_type: 'weekly', period_start: '2026-11-11T02:00:00Z', period_end: '2026-11-18T02:00:00Z', is_unified_billing_user: true, monthly_limit_cents: 0, used_cents: 0, prepaid_balance: 0 }, grok_local_usage: local(1200, 4), grok_request_quota: { limit: 8300, remaining: 8300 }, grok_token_quota: { limit: 53_000_000, remaining: 53_000_000 }, grok_quota_snapshot_state: 'billing_observed' })
    render(<AccountUsageCell account={grok(3861)} />)
    await waitFor(() => expect(bar('admin.accounts.usageWindow.grokRequests').dataset.utilization).toBe('100'))
    expect(bar('admin.accounts.usageWindow.grokTokens').dataset.utilization).toBe('100')
    expect(document.body).toHaveTextContent('8.3K / 8.3K'); expect(document.body).toHaveTextContent('53.0M / 53.0M')
    expect(document.body).not.toHaveTextContent('4 req'); expect(document.body).not.toHaveTextContent('admin.accounts.usageWindow.grokUnknown')
    expect(screen.queryByText('7d')).toBeNull(); expect(screen.queryByText('30d')).toBeNull()
  })

  it.each([{ name: 'partly used', limit: 100, remaining: 25, percent: 25, amount: '25 / 100' }, { name: 'exhausted', limit: 100, remaining: 0, percent: 0, amount: '0 / 100' }, { name: 'negative remaining', limit: 100, remaining: -2, percent: 0, amount: '0 / 100' }, { name: 'remaining above limit', limit: 100, remaining: 101, percent: 100, amount: '100 / 100' }])('bounds Grok header fallback for $name', async ({ limit, remaining, percent, amount }) => {
    render(<AccountUsageCell account={grok(4420)} requestBatchedUsage={vi.fn()} batchedUsage={{ subscription_tier: 'supergrok', grok_token_quota: { limit, remaining }, grok_quota_snapshot_state: 'billing_observed' } as AccountUsageInfo} />)
    expect(bar('admin.accounts.usageWindow.grokTokens').dataset.utilization).toBe(String(percent))
    expect(bar('admin.accounts.usageWindow.grokTokens').dataset.remaining).toBe('true'); expect(document.body).toHaveTextContent(amount)
    expect(document.body).not.toHaveTextContent('admin.accounts.usageWindow.grokUnknown')
  })

  it.each([{ reset: { reset_at: '2026-12-01T00:00:00Z' }, expected: '2026-12-01T00:00:00.000Z' }, { reset: { reset_unix: 1796083200 }, expected: '2026-12-01T00:00:00.000Z' }, { reset: {}, expected: '' }, { reset: { reset_at: 'invalid' }, expected: '' }])('uses only an observed valid Grok reset time (%j)', ({ reset, expected }) => {
    render(<AccountUsageCell account={grok(4423)} requestBatchedUsage={vi.fn()} batchedUsage={{ subscription_tier: 'supergrok', grok_token_quota: { limit: 100, remaining: 25, ...reset } } as AccountUsageInfo} />)
    expect(bar('admin.accounts.usageWindow.grokTokens').dataset.resetsAt).toBe(expected)
  })

  it.each([{ limit: 0, remaining: 0 }, { limit: -1, remaining: 10 }, { limit: 100, remaining: null }, { limit: null, remaining: 10 }, { limit: Number.POSITIVE_INFINITY, remaining: 10 }, { limit: 100, remaining: Number.NaN }])('does not display incomplete or invalid Grok header quotas (%j)', quota => {
    render(<AccountUsageCell account={grok(4421)} requestBatchedUsage={vi.fn()} batchedUsage={{ subscription_tier: 'supergrok', grok_billing: { period_type: 'weekly', is_unified_billing_user: true }, grok_token_quota: quota, grok_quota_snapshot_state: 'billing_observed' } as AccountUsageInfo} />)
    expect(bars()).toHaveLength(0); expect(document.body).toHaveTextContent('admin.accounts.usageWindow.grokBillingQuotaUnavailable'); expect(document.body).not.toHaveTextContent('admin.accounts.usageWindow.grokUnknown')
  })

  it('manual probe refreshes the account-list batch and replaces unknown with quotas', async () => {
    const account = grok(4422); const requestBatchedUsage = vi.fn()
    queryQuota.mockResolvedValue({ source: 'hybrid_probe', headers_observed: true, snapshot: { tokens: { limit: 1000, remaining: 250 } } })
    const view = render(<AccountUsageCell account={account} requestBatchedUsage={requestBatchedUsage} batchedUsage={{ subscription_tier: 'supergrok' } as AccountUsageInfo} />)
    expect(document.body).toHaveTextContent('admin.accounts.usageWindow.grokUnknown')
    fireEvent.click(screen.getByText('admin.accounts.usageWindow.grokProbe'))
    await waitFor(() => expect(queryQuota).toHaveBeenCalledWith(4422))
    expect(requestBatchedUsage).toHaveBeenCalledWith(account, { force: true })
    view.rerender(<AccountUsageCell account={account} requestBatchedUsage={requestBatchedUsage} batchedUsage={{ subscription_tier: 'supergrok', grok_billing: { period_type: 'weekly', is_unified_billing_user: true }, grok_quota_snapshot_state: 'billing_observed', grok_token_quota: { limit: 1000, remaining: 250, reset_at: '2026-12-01T00:00:00Z' } } as AccountUsageInfo} />)
    expect(document.body).toHaveTextContent('250 / 1.0K'); expect(bar('admin.accounts.usageWindow.grokTokens').dataset.utilization).toBe('25')
    expect(document.body).not.toHaveTextContent('admin.accounts.usageWindow.grokUnknown')
  })

  it('shows paid monthly limits as 30d without free 24h', async () => {
    getUsage.mockResolvedValue({ grok_billing: { period_type: 'weekly', usage_percent: null, used_percent: 12, monthly_limit_cents: 25_000, used_cents: 3_000, plan: '' }, grok_entitlement_status: 'free', grok_token_quota: { limit: 1000, remaining: 250 } })
    render(<AccountUsageCell account={grok(4402)} />)
    await waitFor(() => expect(bar('30d')).toBeVisible())
    expect(screen.queryByText('24h')).toBeNull()
  })

  it('uses the official weekly billing percentage when available', async () => {
    getUsage.mockResolvedValue({ grok_billing: { period_type: 'weekly', usage_percent: 37, period_end: '2026-07-16T03:25:00Z', plan: 'SuperGrok' }, grok_local_usage: local(2_200_000), grok_request_quota: { limit: 100, remaining: 100 }, grok_token_quota: { limit: 2_000_000, remaining: 2_000_000 } })
    render(<AccountUsageCell account={grok(4201)} />)
    await waitFor(() => expect(bar('7d').dataset.utilization).toBe('37'))
    expect(bar('7d').dataset.resetsAt).toBe('2026-07-16T03:25:00Z')
    expect(screen.queryByText('admin.accounts.usageWindow.grokRequests')).toBeNull(); expect(screen.queryByText('admin.accounts.usageWindow.grokTokens')).toBeNull()
  })

  it.each([{ tokens: 0, expected: 0 }, { tokens: 500_000, expected: 50 }, { tokens: 1_000_000, expected: 100 }, { tokens: 1_100_000, expected: 100 }])('derives Grok Free 1M quota from local tokens $tokens', async ({ tokens, expected }) => {
    getUsage.mockResolvedValue({ grok_free_token_limit: 1_000_000, grok_billing: { period_type: 'weekly', usage_percent: null, plan: '' }, grok_local_usage_24h: local(tokens), grok_request_quota: { limit: 100, remaining: 100 }, grok_token_quota: { limit: 1_000_000, remaining: 1_000_000 } })
    render(<AccountUsageCell account={grok(4300 + expected)} />)
    await waitFor(() => expect(bar('24h').dataset.utilization).toBe(String(expected)))
    expect(bars()).toHaveLength(1); expect(screen.queryByText('admin.accounts.usageWindow.grokRequests')).toBeNull(); expect(screen.queryByText('7d')).toBeNull()
  })

  it('uses rolling 24h usage instead of today-only usage', async () => {
    getUsage.mockResolvedValue({ grok_free_token_limit: 1_000_000, grok_billing: { period_type: 'weekly', usage_percent: null, plan: '' }, grok_local_usage: local(250_000, 2), grok_local_usage_24h: local(750_000, 12) })
    render(<AccountUsageCell account={grok(4398)} todayStats={{ requests: 2, tokens: 200_000, cost: 0, standard_cost: 0 }} />)
    await waitFor(() => expect(bar('24h').dataset.utilization).toBe('75'))
    expect(bar('24h').dataset.tokens).toBe('750000'); expect(screen.queryByText('7d')).toBeNull()
  })

  it('does not substitute today stats when rolling 24h usage is unavailable', async () => {
    getUsage.mockResolvedValue({ grok_free_token_limit: 1_000_000, grok_billing: { period_type: 'weekly', usage_percent: null, plan: '' }, grok_local_usage: local(250_000, 1) })
    render(<AccountUsageCell account={grok(4399)} todayStats={{ requests: 4, tokens: 1_000_000, cost: 0, standard_cost: 0, user_cost: 0 }} />)
    await waitFor(() => expect(getUsage).toHaveBeenCalledOnce())
    expect(bars()).toHaveLength(0); expect(screen.queryByText('24h')).toBeNull()
  })

  it('shows JWT free 24h despite leftover Heavy billing metrics', async () => {
    getUsage.mockResolvedValue({ grok_free_token_limit: 500_000, subscription_tier: 'free', grok_billing: { plan: 'SuperGrok Heavy', monthly_limit_cents: 150_000, usage_percent: 10, used_percent: 5 }, grok_local_usage_24h: local(250_000, 2) })
    render(<AccountUsageCell account={grok(4404)} />)
    await waitFor(() => expect(bar('24h')).toBeVisible())
    expect(screen.queryByText('7d')).toBeNull(); expect(screen.queryByText('30d')).toBeNull()
  })

  it('keeps SuperGrok Lite on paid 7d rather than free 24h', async () => {
    getUsage.mockResolvedValue({ subscription_tier: 'supergrok_lite', grok_billing: { period_type: 'weekly', plan: 'SuperGrok', usage_percent: 20 }, grok_local_usage_24h: local(100, 1) })
    render(<AccountUsageCell account={grok(4405)} />)
    await waitFor(() => expect(bar('7d').dataset.utilization).toBe('20'))
    expect(screen.queryByText('24h')).toBeNull()
  })

  it('keeps credential Free 1M fallback when billing is unavailable', async () => {
    getUsage.mockResolvedValue({ grok_free_token_limit: 1_000_000, subscription_tier: 'FREE', grok_local_usage_24h: local(1_000_000, 3) })
    render(<AccountUsageCell account={grok(4403)} />)
    await waitFor(() => expect(bar('24h').dataset.utilization).toBe('100'))
  })

  it('shows rolling local usage chips on the Free 24h bar', async () => {
    getUsage.mockResolvedValue({ grok_free_token_limit: 1_000_000, grok_billing: { period_type: 'weekly', usage_percent: null, plan: '' }, grok_local_usage: local(250_000, 2), grok_local_usage_24h: { ...local(750_000, 12), cost: 0.12, standard_cost: 0.12, user_cost: 0.04 } })
    render(<AccountUsageCell account={grok(4410)} />)
    await waitFor(() => expect(bar('24h').dataset.tokens).toBe('750000'))
    expect(bar('24h').dataset.utilization).toBe('75'); expect(screen.queryByText('7d')).toBeNull()
  })

  it('shows period-aligned local 7d and 30d usage for SuperGrok and Heavy', async () => {
    getUsage.mockResolvedValue({ subscription_tier: 'SuperGrok Heavy', grok_billing: { period_type: 'weekly', usage_percent: 37, used_percent: 12, monthly_limit_cents: 150_000, period_end: '2026-07-16T03:25:00Z', billing_period_end: '2026-08-01T00:00:00Z', plan: 'SuperGrok Heavy' }, grok_local_usage: local(99, 1), grok_local_usage_24h: local(100, 2), grok_local_usage_7d: local(2_200_000, 8), grok_local_usage_monthly: local(8_000_000, 20) })
    render(<AccountUsageCell account={grok(4411)} />)
    await waitFor(() => expect(bar('7d').dataset.utilization).toBe('37'))
    expect(bar('7d').dataset.tokens).toBe('2200000'); expect(bar('30d').dataset.utilization).toBe('12'); expect(bar('30d').dataset.tokens).toBe('8000000')
    expect(screen.queryByText('24h')).toBeNull()
  })

  it('falls back to official seven_day and thirty_day window stats for paid bars', async () => {
    getUsage.mockResolvedValue({ subscription_tier: 'SuperGrok', grok_billing: { period_type: 'weekly', usage_percent: 20, used_percent: 8, monthly_limit_cents: 25_000, plan: 'SuperGrok' }, seven_day: { utilization: 20, window_stats: { requests: 6, tokens: 1_500_000, cost: 3.1, standard_cost: 3.1 } }, thirty_day: { utilization: 8, window_stats: { requests: 14, tokens: 4_400_000, cost: 9.2, standard_cost: 9.2 } } })
    render(<AccountUsageCell account={grok(4412)} />)
    await waitFor(() => expect(bar('7d').dataset.tokens).toBe('1500000'))
    expect(bar('7d').dataset.utilization).toBe('20'); expect(bar('30d').dataset.tokens).toBe('4400000'); expect(bar('30d').dataset.utilization).toBe('8')
  })

  it('hides zero prepaid and used/limit when monthly limit is zero', async () => {
    getUsage.mockResolvedValue({ subscription_tier: 'SuperGrok', grok_billing: { period_type: 'weekly', usage_percent: 20, prepaid_balance: 0, monthly_limit: 0, monthly_used: 3.5, plan: 'SuperGrok' } })
    render(<AccountUsageCell account={grok(4413)} />)
    await waitFor(() => expect(getUsage).toHaveBeenCalledOnce())
    expect(document.body).not.toHaveTextContent('admin.accounts.usageWindow.grokPrepaid'); expect(document.body).not.toHaveTextContent('admin.accounts.usageWindow.grokUsed'); expect(document.body).not.toHaveTextContent('3.5/0')
  })

  it('shows used/limit without prepaid, and prepaid without zero monthly limit', async () => {
    getUsage.mockResolvedValueOnce({ subscription_tier: 'SuperGrok', grok_billing: { period_type: 'weekly', usage_percent: 20, monthly_limit: 25, monthly_used: 3.5, plan: 'SuperGrok' } })
    const view = render(<AccountUsageCell account={grok(4414)} />)
    await waitFor(() => expect(document.body).toHaveTextContent('admin.accounts.usageWindow.grokUsed'))
    expect(document.body).toHaveTextContent('3.50/25.0'); expect(document.body).not.toHaveTextContent('admin.accounts.usageWindow.grokPrepaid')
    view.unmount()
    getUsage.mockResolvedValueOnce({ subscription_tier: 'SuperGrok Heavy', grok_billing: { period_type: 'weekly', usage_percent: 20, prepaid_balance: 12.5, monthly_limit: 0, monthly_used: 8, plan: 'SuperGrok Heavy' } })
    render(<AccountUsageCell account={grok(4415)} />)
    await waitFor(() => expect(document.body).toHaveTextContent('admin.accounts.usageWindow.grokPrepaid'))
    expect(document.body).toHaveTextContent('$12.5'); expect(document.body).not.toHaveTextContent('admin.accounts.usageWindow.grokUsed'); expect(document.body).not.toHaveTextContent('8.00/0')
  })
})


describe('AccountUsageCell Gemini, Antigravity and lifecycle edges', () => {
  it.each([
    { name: 'google one free tier', credentials: { oauth_type: 'google_one', tier_id: 'google_one_free' }, label: 'google one free', cls: 'surface-inset' },
    { name: 'google one pro tier', credentials: { oauth_type: 'google_one', tier_id: 'google_ai_pro' }, label: 'google one pro', cls: 'text-blue-600' },
    { name: 'google one ultra tier', credentials: { oauth_type: 'google_one', tier_id: 'google_ai_ultra' }, label: 'google one ultra', cls: 'text-purple-600' },
    { name: 'google one premium alias', credentials: { oauth_type: 'google_one', tier_id: 'AI_PREMIUM' }, label: 'google one pro', cls: 'text-blue-600' },
    { name: 'google one unlimited alias', credentials: { oauth_type: 'google_one', tier_id: 'GOOGLE_ONE_UNLIMITED' }, label: 'google one ultra', cls: 'text-purple-600' },
    { name: 'google one unknown fallback', credentials: { oauth_type: 'google_one', tier_id: 'mystery' }, label: 'google one', cls: 'surface-inset' },
    { name: 'code assist enterprise', credentials: { project_id: 'p', tier_id: 'gcp_enterprise' }, label: 'gcp enterprise', cls: 'text-purple-600' },
    { name: 'code assist standard', credentials: { project_id: 'p' }, label: 'gcp standard', cls: 'text-blue-600' },
    { name: 'client paid', credentials: { oauth_type: 'ai_studio', tier_id: 'aistudio_paid' }, label: 'client paid', cls: 'text-blue-600' },
    { name: 'client unknown', credentials: { oauth_type: 'ai_studio', tier_id: 'mystery' }, label: 'client', cls: 'text-blue-600' },
  ])('renders Gemini channel badge for $name', async ({ credentials, label, cls }) => {
    getUsage.mockResolvedValue({})
    render(<AccountUsageCell account={makeAccount({ id: 7001, platform: 'gemini', type: 'oauth', credentials, extra: {} })} />)
    const badge = await screen.findByText(label)
    expect(badge).toBeVisible()
    expect(badge.className).toContain(cls)
  })

  it('renders separate Gemini pro and flash daily bars with matching colors', async () => {
    getUsage.mockResolvedValue({ gemini_pro_daily: { utilization: 21, resets_at: null }, gemini_flash_daily: { utilization: 42, resets_at: null } })
    render(<AccountUsageCell account={makeAccount({ id: 7002, platform: 'gemini', type: 'apikey', credentials: { base_url: 'https://generativelanguage.googleapis.com', tier_id: 'aistudio_paid' }, extra: {} })} />)
    await waitFor(() => expect(bar('pro').dataset.utilization).toBe('21'))
    expect(bar('flash').dataset.utilization).toBe('42')
  })

  it.each([
    { name: 'paidTier', extra: { load_code_assist: { paidTier: { id: 'g1-pro-tier' }, ineligibleTiers: [{}] } }, label: 'admin.accounts.tier.pro' },
    { name: 'currentTier free', extra: { load_code_assist: { currentTier: { id: 'free-tier' } } }, label: 'admin.accounts.tier.free' },
    { name: 'currentTier ultra', extra: { load_code_assist: { currentTier: { id: 'g1-ultra-tier' } } }, label: 'admin.accounts.tier.ultra' },
    { name: 'malformed tiers', extra: { load_code_assist: { paidTier: { id: 1 }, currentTier: { id: 2 } } }, label: '' },
  ])('resolves Antigravity load_code_assist tier for $name', async ({ extra, label }) => {
    getUsage.mockResolvedValue({})
    render(<AccountUsageCell account={makeAccount({ id: 7003, platform: 'antigravity', type: 'oauth', extra })} />)
    await waitFor(() => expect(getUsage).toHaveBeenCalled())
    if (label) expect(screen.getByText(label)).toBeVisible()
    else expect(document.body).not.toHaveTextContent('admin.accounts.tier.')
  })

  it('labels Antigravity rate limits, default forbidden state and keeps failed clipboard copies silent', async () => {
    getUsage.mockResolvedValueOnce({ error_code: 'rate_limited', error: 'quota unavailable' })
    const rate = render(<AccountUsageCell account={makeAccount({ id: 7004, platform: 'antigravity', type: 'oauth', extra: {} })} />)
    expect(await screen.findByText('admin.accounts.rateLimited')).toBeVisible()
    rate.unmount()

    getUsage.mockResolvedValueOnce({ is_forbidden: true })
    const forbidden = render(<AccountUsageCell account={makeAccount({ id: 7005, platform: 'antigravity', type: 'oauth', extra: {} })} />)
    expect(await screen.findByText('admin.accounts.forbidden')).toBeVisible()
    expect(screen.queryByTitle('admin.accounts.copyLink')).not.toBeInTheDocument()
    forbidden.unmount()

    const writeText = vi.fn().mockRejectedValue(new Error('clipboard denied'))
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    getUsage.mockResolvedValueOnce({ is_forbidden: true, forbidden_type: 'validation', validation_url: 'https://verify.example/denied' })
    render(<AccountUsageCell account={makeAccount({ id: 7006, platform: 'antigravity', type: 'oauth', extra: {} })} />)
    const copy = await screen.findByTitle('admin.accounts.copyLink')
    fireEvent.click(copy)
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://verify.example/denied'))
    expect(screen.getByTitle('admin.accounts.copyLink')).toHaveTextContent('admin.accounts.copyLink')
    Reflect.deleteProperty(navigator, 'clipboard')
  })

  it.each([
    { name: 'monthly cents', billing: { period_type: 'monthly', used_percent: null, monthly_limit_cents: 25000, used_cents: 5000, plan: 'SuperGrok' }, barLabel: '30d', utilization: '20' },
    { name: 'weekly cents fallback', billing: { period_type: 'weekly', usage_percent: 37, used_percent: 12, monthly_limit_cents: 25000, used_cents: 3000, plan: 'SuperGrok' }, barLabel: '30d', utilization: '12' },
  ])('derives Grok monthly utilization from $name', async ({ billing, barLabel, utilization }) => {
    getUsage.mockResolvedValue({ subscription_tier: 'SuperGrok', grok_billing: billing })
    render(<AccountUsageCell account={grok(7100)} />)
    await waitFor(() => expect(bar(barLabel).dataset.utilization).toBe(utilization))
  })

  it('omits the Grok 30d bar for weekly billing without a monthly limit and formats missing used values as zero', async () => {
    getUsage.mockResolvedValueOnce({ subscription_tier: 'SuperGrok', grok_billing: { period_type: 'weekly', usage_percent: 37, used_percent: 12, plan: 'SuperGrok' } })
    const first = render(<AccountUsageCell account={grok(7101)} />)
    await waitFor(() => expect(bar('7d').dataset.utilization).toBe('37'))
    expect(screen.queryByText('30d')).not.toBeInTheDocument()
    first.unmount()

    getUsage.mockResolvedValueOnce({ subscription_tier: 'SuperGrok', grok_billing: { period_type: 'weekly', usage_percent: 20, monthly_limit: 25, monthly_used: Number.NaN, plan: 'SuperGrok' } })
    render(<AccountUsageCell account={grok(7102)} />)
    await waitFor(() => expect(document.body).toHaveTextContent('admin.accounts.usageWindow.grokUsed'))
    expect(document.body).toHaveTextContent('0/25.0')
  })

  it('classifies Grok plan labels when tier headers are absent and bounds free token limits', async () => {
    getUsage.mockResolvedValueOnce({ grok_billing: { period_type: 'weekly', usage_percent: null, plan: 'SuperGrok' } })
    const paid = render(<AccountUsageCell account={grok(7103)} />)
    await waitFor(() => expect(document.body).toHaveTextContent('admin.accounts.usageWindow.grokBillingQuotaUnavailable'))
    paid.unmount()

    getUsage.mockResolvedValueOnce({ grok_billing: { period_type: 'weekly', usage_percent: null, plan: 'Free' }, grok_free_token_limit: 1_000_000, grok_local_usage_24h: local(500_000) })
    const free = render(<AccountUsageCell account={grok(7104)} />)
    await waitFor(() => expect(bar('24h').dataset.utilization).toBe('50'))
    free.unmount()

    getUsage.mockResolvedValueOnce({ grok_billing: { period_type: 'weekly', usage_percent: null, plan: 'Free' }, grok_free_token_limit: 0 })
    render(<AccountUsageCell account={grok(7105)} />)
    await waitFor(() => expect(document.body).toHaveTextContent('admin.accounts.usageWindow.grokUnknown'))
  })

  it.each([30, 90])('shows Grok retry-after guidance for %s seconds', async seconds => {
    getUsage.mockResolvedValue({ subscription_tier: 'SuperGrok', grok_billing: { period_type: 'weekly', usage_percent: 20, plan: 'SuperGrok' }, grok_retry_after_seconds: seconds })
    render(<AccountUsageCell account={grok(7110 + seconds)} />)
    expect(await screen.findByText(/admin\.accounts\.usageWindow\.grokRetryAfter/)).toBeVisible()
  })

  it('uses fixed local quota reset timestamps instead of rolling windows', () => {
    render(<AccountUsageCell account={makeAccount({ id: 7201, platform: 'anthropic', type: 'apikey', quota_daily_limit: 10, quota_daily_used: 5, quota_weekly_limit: 20, quota_weekly_used: 5, extra: { quota_daily_reset_mode: 'fixed', quota_daily_reset_at: '2026-12-01T00:00:00Z', quota_weekly_reset_mode: 'fixed', quota_weekly_reset_at: '2026-12-08T00:00:00Z' } })} />)
    expect(bar('1d').dataset.resetsAt).toBe('2026-12-01T00:00:00Z')
    expect(bar('7d').dataset.resetsAt).toBe('2026-12-08T00:00:00Z')
  })

  it('renders API key local quota bars with fixed and rolling reset times', () => {
    const dailyResetAt = '2026-12-20T03:00:00Z'
    const weeklyStart = '2026-12-15T00:00:00Z'
    render(<AccountUsageCell account={makeAccount({
      id: 9300,
      platform: 'openai',
      type: 'apikey',
      quota_daily_limit: 10,
      quota_daily_used: 5,
      quota_weekly_limit: 20,
      quota_weekly_used: 10,
      quota_limit: 100,
      quota_used: 40,
      extra: { quota_daily_reset_mode: 'fixed', quota_daily_reset_at: dailyResetAt, quota_weekly_start: weeklyStart },
    })} />)
    expect(bar('1d').dataset.utilization).toBe('50')
    expect(bar('1d').dataset.resetsAt).toBe(dailyResetAt)
    expect(bar('1d').dataset.color).toBe('indigo')
    expect(bar('7d').dataset.utilization).toBe('50')
    expect(bar('7d').dataset.resetsAt).toBe(new Date(new Date(weeklyStart).getTime() + 7 * 24 * 3600 * 1000).toISOString())
    expect(bar('7d').dataset.color).toBe('emerald')
    expect(bar('total').dataset.utilization).toBe('40')
    expect(bar('total').dataset.resetsAt).toBe('')
    expect(bar('total').dataset.color).toBe('purple')
  })

  it('renders a placeholder for an OAuth platform without a dedicated usage panel', () => {
    render(<AccountUsageCell account={makeAccount({ id: 7202, platform: 'bedrock', type: 'oauth' })} />)
    expect(screen.getByText('-')).toBeVisible()
    expect(getUsage).not.toHaveBeenCalled()
  })

  it('forces a parent batch refresh for a manual refresh token and ignores non-usage accounts', async () => {
    const batch = vi.fn()
    const batchAccount = makeAccount({ id: 7301, platform: 'openai', type: 'oauth', updated_at: '2026-03-07T10:00:00Z', extra: {} })
    const view = render(<AccountUsageCell account={batchAccount} requestBatchedUsage={batch} manualRefreshToken={0} />)
    await waitFor(() => expect(batch).toHaveBeenCalled())
    batch.mockClear()
    view.rerender(<AccountUsageCell account={batchAccount} requestBatchedUsage={batch} manualRefreshToken={1} />)
    await waitFor(() => expect(batch).toHaveBeenCalledWith(batchAccount, { force: true }))
    view.unmount()

    const nonUsage = makeAccount({ id: 7302, platform: 'anthropic', type: 'apikey', updated_at: '2026-03-07T10:00:00Z', extra: {} })
    const second = render(<AccountUsageCell account={nonUsage} manualRefreshToken={0} />)
    second.rerender(<AccountUsageCell account={{ ...nonUsage, updated_at: '2026-03-07T10:01:00Z' }} manualRefreshToken={1} />)
    await act(async () => {})
    expect(getUsage).not.toHaveBeenCalled()
  })

  it('falls loads back immediately on mobile when IntersectionObserver is unavailable', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    vi.stubGlobal('IntersectionObserver', undefined)
    getUsage.mockResolvedValue({ five_hour: { utilization: 44, resets_at: null, remaining_seconds: 0 } })
    render(<AccountUsageCell account={makeAccount({ id: 7401, platform: 'anthropic', type: 'oauth' })} />)
    await waitFor(() => expect(getUsage).toHaveBeenCalledExactlyOnceWith(7401, 'passive', false))
    await waitFor(() => expect(bar('5h').dataset.utilization).toBe('44'))
  })

  it('tracks desktop media changes through the registered listener', async () => {
    const listeners: Array<(event: { matches: boolean }) => void> = []
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => { listeners.push(listener) }, removeEventListener: vi.fn() }))
    getUsage.mockResolvedValue({ five_hour: { utilization: 41, resets_at: null, remaining_seconds: 0 } })
    const view = render(<AccountUsageCell account={makeAccount({ id: 7402, platform: 'anthropic', type: 'oauth' })} />)
    await waitFor(() => expect(bar('5h').dataset.utilization).toBe('41'))
    expect(listeners).toHaveLength(1)
    await act(async () => listeners[0]!({ matches: false }))
    await act(async () => listeners[0]!({ matches: true }))
    expect(bar('5h').dataset.utilization).toBe('41')
    view.unmount()
  })
})

describe('AccountUsageCell behavior coverage', () => {
  it('renders antigravity tier badges, ineligible warnings, quota groups, credits and error labels', async () => {
    getUsage.mockResolvedValueOnce({
      antigravity_quota_groups: [
        { key: 'gemini', name: 'Gemini', windows: [{ window: '5h', utilization: 12.4, resets_at: 'r1' }, { window: 'weekly', utilization: null }] },
        { key: 'gemini-argon-wtu', name: 'Argon', windows: [{ window: '5h', utilization: 5 }] },
        { key: '3p', name: 'Other', windows: [{ window: 'weekly', utilization: 20 }] },
      ],
      ai_credits: [{ amount: 1.4 }, { amount: 2.2 }],
    })
    const account = makeAccount({ id: 101, platform: 'antigravity', type: 'oauth', extra: { load_code_assist: { paidTier: { id: 'g1-pro-tier' }, ineligibleTiers: [{ id: 'x' }] } } })
    const view = render(<AccountUsageCell account={account} />)
    await waitFor(() => expect(bars()).toHaveLength(4))
    expect(document.body).toHaveTextContent('admin.accounts.tier.pro')
    expect(document.body).toHaveTextContent('admin.accounts.ineligibleWarning')
    expect(screen.getByText('admin.accounts.tier.pro').className).toContain('blue')
    expect(bars().map(item => [item.dataset.label, item.dataset.utilization, item.dataset.resetsAt, item.dataset.color])).toEqual([
      ['admin.accounts.usageWindow.antigravityGemini5h', '12', 'r1', 'emerald'],
      ['admin.accounts.usageWindow.antigravityGeminiWeekly', '0', '', 'indigo'],
      ['admin.accounts.usageWindow.antigravityArgon5h', '5', '', 'indigo'],
      ['admin.accounts.usageWindow.antigravityOtherWeekly', '20', '', 'purple'],
    ])
    expect(document.body).toHaveTextContent('admin.accounts.aiCreditsBalance')
    expect(document.body).toHaveTextContent('4')

    view.rerender(<AccountUsageCell account={makeAccount({ id: 101, platform: 'antigravity', type: 'oauth', extra: { load_code_assist: { paidTier: { id: 'g1-ultra-tier' }, ineligibleTiers: [] } } })} />)
    expect(document.body).toHaveTextContent('admin.accounts.tier.ultra')
    expect(screen.getByText('admin.accounts.tier.ultra').className).toContain('purple')
    expect(document.body).not.toHaveTextContent('admin.accounts.ineligibleWarning')

    view.rerender(<AccountUsageCell account={makeAccount({ id: 101, platform: 'antigravity', type: 'oauth', extra: { load_code_assist: { currentTier: { id: 'free-tier' }, ineligibleTiers: 'bad' } } })} />)
    expect(document.body).toHaveTextContent('admin.accounts.tier.free')
    expect(screen.getByText('admin.accounts.tier.free').className).toContain('surface-inset')
    expect(document.body).not.toHaveTextContent('admin.accounts.ineligibleWarning')

    view.rerender(<AccountUsageCell account={makeAccount({ id: 101, platform: 'antigravity', type: 'oauth', extra: {} })} />)
    expect(document.body).not.toHaveTextContent('admin.accounts.tier.')
    view.rerender(<AccountUsageCell account={makeAccount({ id: 101, platform: 'antigravity', type: 'oauth', extra: undefined as never })} />)
    expect(document.body).not.toHaveTextContent('admin.accounts.tier.')
    view.unmount()

    getUsage.mockResolvedValueOnce({
      antigravity_quota: {
        'gemini-3-pro-low': { utilization: 5, reset_time: '2026-12-20' },
        'gemini-3-pro-high': { utilization: 9, reset_time: '2026-12-19' },
        'gemini-3-flash': { utilization: 0, reset_time: null },
      },
      ai_credits: [{ amount: 0 }],
    })
    const apiView = render(<AccountUsageCell account={makeAccount({ id: 102, platform: 'antigravity', type: 'oauth', extra: {} })} />)
    await waitFor(() => expect(bars()).toHaveLength(2))
    expect(bars().map(item => [item.dataset.label, item.dataset.utilization, item.dataset.resetsAt])).toEqual([
      ['admin.accounts.usageWindow.gemini3Pro', '9', '2026-12-19'],
      ['admin.accounts.usageWindow.gemini3Flash', '0', ''],
    ])
    expect(document.body).not.toHaveTextContent('admin.accounts.aiCreditsBalance')
    apiView.unmount()

    const missingLoaded = vi.fn()
    getUsage.mockResolvedValueOnce({ antigravity_quota: { missing: { utilization: 50, reset_time: '2026-12-20' } } })
    const missingView = render(<AccountUsageCell account={makeAccount({ id: 102, platform: 'antigravity', type: 'oauth', extra: {} })} onUsageLoaded={missingLoaded} />)
    await waitFor(() => expect(missingLoaded).toHaveBeenCalled())
    expect(bars()).toHaveLength(0)
    expect(document.body).not.toHaveTextContent('admin.accounts.aiCreditsBalance')
    missingView.unmount()

    const emptyLoaded = vi.fn()
    getUsage.mockResolvedValueOnce({ antigravity_quota_groups: [], ai_credits: [{ amount: 0 }, { amount: -1 }] })
    const emptyView = render(<AccountUsageCell account={makeAccount({ id: 104, platform: 'antigravity', type: 'oauth', extra: {} })} onUsageLoaded={emptyLoaded} />)
    await waitFor(() => expect(emptyLoaded).toHaveBeenCalled())
    expect(bars()).toHaveLength(0)
    expect(document.body).not.toHaveTextContent('admin.accounts.aiCreditsBalance')
    expect(screen.getByText('-')).toBeVisible()
    emptyView.unmount()

    for (const [code, key] of [
      ['rate_limited', 'admin.accounts.rateLimited'],
      ['access_token_expired', 'admin.accounts.accessTokenExpired'],
      ['unauthenticated', 'admin.accounts.usageAuthenticationFailed'],
      ['other', 'admin.accounts.usageError'],
    ] as const) {
      getUsage.mockResolvedValueOnce({ error: 'quota failed', error_code: code })
      const errorView = render(<AccountUsageCell account={makeAccount({ id: 105, platform: 'antigravity', type: 'oauth', extra: {} })} />)
      expect(await screen.findByText(key)).toBeVisible()
      errorView.unmount()
    }
  })

  it('shows forbidden validation links with timed copy feedback and label variants', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    getUsage.mockResolvedValueOnce({ is_forbidden: true, forbidden_type: 'validation', validation_url: 'https://verify.example/url' })
    const view = render(<AccountUsageCell account={makeAccount({ id: 103 })} />)
    expect(await screen.findByText('admin.accounts.forbiddenValidation')).toBeVisible()
    expect(screen.getByTitle('admin.accounts.openVerification')).toHaveAttribute('href', 'https://verify.example/url')
    expect(screen.getByTitle('admin.accounts.copyLink')).toHaveTextContent('admin.accounts.copyLink')
    try {
      vi.useFakeTimers()
      await act(async () => { fireEvent.click(screen.getByTitle('admin.accounts.copyLink')); await Promise.resolve() })
      expect(writeText).toHaveBeenCalledWith('https://verify.example/url')
      expect(screen.getByTitle('admin.accounts.copyLink')).toHaveTextContent('admin.accounts.linkCopied')
      act(() => { vi.advanceTimersByTime(2000) })
      expect(screen.getByTitle('admin.accounts.copyLink')).toHaveTextContent('admin.accounts.copyLink')

      writeText.mockRejectedValueOnce(new Error('denied'))
      await act(async () => { fireEvent.click(screen.getByTitle('admin.accounts.copyLink')); await Promise.resolve(); await Promise.resolve() })
      expect(screen.getByTitle('admin.accounts.copyLink')).toHaveTextContent('admin.accounts.copyLink')
    } finally {
      vi.useRealTimers()
    }
    view.unmount()

    writeText.mockClear()
    getUsage.mockResolvedValueOnce({ is_forbidden: true, forbidden_type: 'validation', validation_url: '' })
    const noUrl = render(<AccountUsageCell account={makeAccount({ id: 103 })} />)
    expect(await screen.findByText('admin.accounts.forbiddenValidation')).toBeVisible()
    expect(screen.queryByTitle('admin.accounts.copyLink')).toBeNull()
    expect(screen.queryByTitle('admin.accounts.openVerification')).toBeNull()
    expect(writeText).not.toHaveBeenCalled()
    noUrl.unmount()

    getUsage.mockResolvedValueOnce({ is_forbidden: true, forbidden_type: 'violation' })
    const violation = render(<AccountUsageCell account={makeAccount({ id: 103 })} />)
    expect(await screen.findByText('admin.accounts.forbiddenViolation')).toBeVisible()
    expect(screen.queryByTitle('admin.accounts.copyLink')).toBeNull()
    violation.unmount()

    getUsage.mockResolvedValueOnce({ is_forbidden: true, forbidden_type: 'other' })
    const other = render(<AccountUsageCell account={makeAccount({ id: 103 })} />)
    expect(await screen.findByText('admin.accounts.forbidden')).toBeVisible()
    expect(screen.queryByTitle('admin.accounts.openVerification')).toBeNull()
    expect(screen.queryByTitle('admin.accounts.copyLink')).toBeNull()
    other.unmount()
    Reflect.deleteProperty(navigator, 'clipboard')
  })

  it('derives Grok billing bars, labels, headers and renders free unknown and error states', async () => {
    for (const [index, prepaid] of [5, 50, 500, 1500].entries()) {
      const expected = ['$5.00', '$50.0', '$500', '$1.5K'][index]
      getUsage.mockResolvedValueOnce({ subscription_tier: 'SuperGrok', grok_billing: { period_type: 'weekly', usage_percent: 20, prepaid_balance: prepaid, monthly_limit: 0 } })
      const view = render(<AccountUsageCell account={grok(3010 + index)} />)
      expect(await screen.findByText(/admin\.accounts\.usageWindow\.grokPrepaid/)).toHaveTextContent(`admin.accounts.usageWindow.grokPrepaid ${expected}`)
      view.unmount()
    }

    getUsage.mockResolvedValueOnce({ subscription_tier: 'SuperGrok', grok_billing: { period_type: 'weekly', usage_percent: 20, monthly_limit: 25, monthly_used: Number.NaN } })
    const nanView = render(<AccountUsageCell account={grok(3020)} />)
    expect(await screen.findByText(/admin\.accounts\.usageWindow\.grokUsed/)).toHaveTextContent('0/25.0')
    nanView.unmount()

    for (const [index, plan] of ['free plan', 'basic'].entries()) {
      getUsage.mockResolvedValueOnce({ grok_billing: { period_type: 'none', plan }, grok_free_token_limit: 100, grok_local_usage_24h: local(50) })
      const view = render(<AccountUsageCell account={grok(3030 + index)} />)
      await waitFor(() => expect(bar('24h').dataset.utilization).toBe('50'))
      view.unmount()
    }

    getUsage.mockResolvedValueOnce({ grok_billing: { period_type: 'none', plan: 'pro' }, grok_free_token_limit: 100, grok_local_usage_24h: local(50) })
    const paidPlan = render(<AccountUsageCell account={grok(3035)} />)
    expect(await screen.findByText('admin.accounts.usageWindow.grokBillingQuotaUnavailable')).toBeVisible()
    expect(bars().some(item => item.dataset.label === '24h')).toBe(false)
    paidPlan.unmount()

    for (const [index, plan] of ['', 'unknown tier', 'free'].entries()) {
      getUsage.mockResolvedValueOnce({ grok_billing: { period_type: 'none', plan }, grok_free_token_limit: 100, grok_local_usage_24h: local(50) })
      const view = render(<AccountUsageCell account={grok(3036 + index)} />)
      await waitFor(() => expect(bar('24h').dataset.utilization).toBe('50'))
      view.unmount()
    }

    getUsage.mockResolvedValueOnce({ subscription_tier: 'SuperGrok', grok_billing: { period_type: 'weekly', usage_percent: 20, plan: 'SuperGrok' }, grok_retry_after_seconds: 30 })
    const retry30 = render(<AccountUsageCell account={grok(3040)} />)
    expect(await screen.findByText(/admin\.accounts\.usageWindow\.grokRetryAfter/)).toHaveTextContent('"time":"30s"')
    retry30.unmount()

    getUsage.mockResolvedValueOnce({ subscription_tier: 'SuperGrok', grok_billing: { period_type: 'weekly', usage_percent: 20, plan: 'SuperGrok' }, grok_retry_after_seconds: 61 })
    const retry61 = render(<AccountUsageCell account={grok(3041)} />)
    expect(await screen.findByText(/admin\.accounts\.usageWindow\.grokRetryAfter/)).toHaveTextContent('"time":"2m"')
    retry61.unmount()

    for (const [index, seconds] of [0, null].entries()) {
      getUsage.mockResolvedValueOnce({ subscription_tier: 'SuperGrok', grok_billing: { period_type: 'weekly', usage_percent: 20, plan: 'SuperGrok' }, grok_retry_after_seconds: seconds })
      const view = render(<AccountUsageCell account={grok(3042 + index)} />)
      await waitFor(() => expect(bar('7d').dataset.utilization).toBe('20'))
      expect(document.body).not.toHaveTextContent('grokRetryAfter')
      view.unmount()
    }

    getUsage.mockResolvedValueOnce({ subscription_tier: 'free', grok_local_usage_24h: { tokens: 75 }, grok_free_token_limit: 0, grok_request_quota: { limit: 10, remaining: 15, reset_at: '2026-12-19T00:00:00Z' }, grok_token_quota: { limit: 20, remaining: -5, reset_unix: 1700000000 } })
    const freeUnknown = render(<AccountUsageCell account={grok(3050)} />)
    expect(await screen.findByText('admin.accounts.usageWindow.grokUnknown')).toBeVisible()
    expect(bars()).toHaveLength(0)
    freeUnknown.unmount()

    getUsage.mockResolvedValueOnce({ subscription_tier: 'free', grok_local_usage_24h: { tokens: 75 }, grok_free_token_limit: 100 })
    const freeBar = render(<AccountUsageCell account={grok(3051)} />)
    await waitFor(() => expect(bar('24h').dataset.utilization).toBe('75'))
    freeBar.unmount()

    getUsage.mockResolvedValueOnce({ subscription_tier: 'pro', grok_billing: { period_type: 'monthly', usage_percent: 42, used_percent: 42, used_cents: 2500, monthly_limit_cents: 10000, monthly_limit: 0, prepaid_balance: 0, billing_period_end: 'bp', period_end: 'pe' } })
    const monthly = render(<AccountUsageCell account={grok(3052)} />)
    await waitFor(() => expect(bar('30d').dataset.utilization).toBe('42'))
    expect(bar('30d').dataset.resetsAt).toBe('bp')
    expect(bars().map(item => item.dataset.label)).toEqual(['30d'])
    expect(document.body).not.toHaveTextContent('admin.accounts.usageWindow.grokPrepaid')
    expect(document.body).not.toHaveTextContent('admin.accounts.usageWindow.grokUsed')
    expect(document.body).not.toHaveTextContent('admin.accounts.usageWindow.grokUnknown')
    monthly.unmount()

    getUsage.mockResolvedValueOnce({ grok_billing: { period_type: 'weekly', usage_percent: 150, period_end: 'wend', monthly_limit_cents: null, used_percent: null, prepaid_balance: 1200, monthly_limit: 2000, monthly_used: 500 } })
    const weekly = render(<AccountUsageCell account={grok(3053)} />)
    await waitFor(() => expect(bar('7d').dataset.utilization).toBe('100'))
    expect(bar('7d').dataset.resetsAt).toBe('wend')
    expect(bars().map(item => item.dataset.label)).toEqual(['7d'])
    expect(document.body).toHaveTextContent('admin.accounts.usageWindow.grokPrepaid $1.2K')
    expect(document.body).toHaveTextContent('admin.accounts.usageWindow.grokUsed 500/2.0K')
    weekly.unmount()

    getUsage.mockResolvedValueOnce({ grok_billing: { period_type: 'monthly', used_percent: null, monthly_limit_cents: 1000, used_cents: 500, monthly_used: 5, prepaid_balance: null } })
    const usedOnly = render(<AccountUsageCell account={grok(3054)} />)
    await waitFor(() => expect(bar('30d').dataset.utilization).toBe('50'))
    expect(bar('30d').dataset.resetsAt).toBe('')
    expect(document.body).toHaveTextContent('admin.accounts.usageWindow.grokUsed 5.00/10.0')
    expect(document.body).not.toHaveTextContent('admin.accounts.usageWindow.grokPrepaid')
    usedOnly.unmount()

    const freeCases = [
      { grok_billing: { plan: 'grok-free', period_type: 'none' } },
      { grok_billing: {}, grok_entitlement_status: 'basic' },
      { grok_billing: {} },
      { grok_billing: { usage_percent: 10 }, subscription_tier: 'free' },
    ]
    for (const [index, usage] of freeCases.entries()) {
      getUsage.mockResolvedValueOnce({ ...usage, grok_free_token_limit: 100, grok_local_usage_24h: local(25) } as AccountUsageInfo)
      const view = render(<AccountUsageCell account={grok(3055 + index)} />)
      await waitFor(() => expect(bar('24h').dataset.utilization).toBe('25'))
      view.unmount()
    }

    getUsage.mockResolvedValueOnce({ grok_billing: null, subscription_tier: 'premium', grok_free_token_limit: 100, grok_local_usage_24h: local(25) } as AccountUsageInfo)
    const premium = render(<AccountUsageCell account={grok(3060)} />)
    expect(await screen.findByText('admin.accounts.usageWindow.grokUnknown')).toBeVisible()
    expect(bars().some(item => item.dataset.label === '24h')).toBe(false)
    premium.unmount()

    getUsage.mockResolvedValueOnce({ grok_billing: null, grok_request_quota: { limit: 10, remaining: 15, reset_at: '2026-12-19T00:00:00Z' }, grok_token_quota: { limit: 20, remaining: -5, reset_unix: 0 } })
    const headers = render(<AccountUsageCell account={grok(3061)} />)
    await waitFor(() => expect(bars()).toHaveLength(2))
    expect(bars().map(item => [item.dataset.label, item.dataset.utilization, item.dataset.resetsAt])).toEqual([
      ['admin.accounts.usageWindow.grokRequests', '100', '2026-12-19T00:00:00.000Z'],
      ['admin.accounts.usageWindow.grokTokens', '0', '1970-01-01T00:00:00.000Z'],
    ])
    expect(document.body).not.toHaveTextContent('admin.accounts.usageWindow.grokUnknown')
    expect(document.body).toHaveTextContent('10 / 10')
    expect(document.body).toHaveTextContent('0 / 20')
    headers.unmount()

    getUsage.mockResolvedValueOnce({ grok_billing: { plan: 'free' }, grok_quota_snapshot_state: 'no_headers', error: 'quota failed', error_code: 'rate_limited', grok_retry_after_seconds: 30 })
    const errored = render(<AccountUsageCell account={grok(3062)} />)
    expect(await screen.findByText('admin.accounts.usageWindow.grokNoHeaders')).toBeVisible()
    expect(document.body).toHaveTextContent('admin.accounts.rateLimited')
    expect(await screen.findByText(/admin\.accounts\.usageWindow\.grokRetryAfter/)).toHaveTextContent('"time":"30s"')
    errored.unmount()
  })

  it('registers legacy media listeners, lazy-loads mobile usage through the observer and falls back without IntersectionObserver', async () => {
    const addListener = vi.fn()
    const removeListener = vi.fn()
    vi.stubGlobal('matchMedia', () => ({ matches: true, addListener, removeListener }))
    getUsage.mockResolvedValueOnce({ five_hour: { utilization: 10 } })
    const desktop = render(<AccountUsageCell account={makeAccount({ id: 501, platform: 'openai', type: 'oauth' })} />)
    await waitFor(() => expect(getUsage).toHaveBeenCalledWith(501))
    expect(addListener).toHaveBeenCalledTimes(1)
    desktop.unmount()
    expect(removeListener).toHaveBeenCalledWith(expect.any(Function))

    let mediaListener: ((event: MediaQueryListEvent) => void) | null = null
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: (_event: string, listener: (event: MediaQueryListEvent) => void) => { mediaListener = listener },
      removeEventListener: vi.fn(),
    }))
    let observerCallback: IntersectionObserverCallback | null = null
    const observe = vi.fn()
    const disconnect = vi.fn()
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: IntersectionObserverCallback) { observerCallback = callback }
      observe = observe
      disconnect = disconnect
      unobserve = vi.fn()
    })
    getUsage.mockClear()
    getUsage.mockResolvedValueOnce({ five_hour: { utilization: 20 } })
    const observed = render(<AccountUsageCell account={makeAccount({ id: 502, platform: 'anthropic', type: 'oauth' })} />)
    await act(async () => {})
    expect(getUsage).not.toHaveBeenCalled()
    expect(observe).toHaveBeenCalled()
    await act(async () => { observerCallback!([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver) })
    expect(getUsage).not.toHaveBeenCalled()
    await act(async () => { observerCallback!([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver) })
    await waitFor(() => expect(getUsage).toHaveBeenCalledWith(502, 'passive', false))
    expect(disconnect).toHaveBeenCalled()
    observed.unmount()

    getUsage.mockClear()
    getUsage.mockResolvedValueOnce({ five_hour: { utilization: 30 } })
    const media = render(<AccountUsageCell account={makeAccount({ id: 503, platform: 'anthropic', type: 'oauth' })} />)
    await act(async () => {})
    expect(getUsage).not.toHaveBeenCalled()
    await act(async () => { mediaListener!({ matches: true } as MediaQueryListEvent) })
    await waitFor(() => expect(getUsage).toHaveBeenCalledWith(503, 'passive', false))
    media.unmount()

    vi.stubGlobal('IntersectionObserver', undefined)
    getUsage.mockClear()
    getUsage.mockResolvedValueOnce({ five_hour: { utilization: 40 } })
    render(<AccountUsageCell account={makeAccount({ id: 504, platform: 'anthropic', type: 'oauth' })} />)
    await waitFor(() => expect(getUsage).toHaveBeenCalledWith(504, 'passive', false))
  })
})
