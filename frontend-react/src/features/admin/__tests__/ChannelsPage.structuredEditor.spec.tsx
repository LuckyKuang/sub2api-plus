import type { ReactNode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ChannelsPage from '../ChannelsPage'

const channelsAPI = vi.hoisted(() => ({ list: vi.fn(), getById: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), syncPricingModels: vi.fn(), getModelDefaultPricing: vi.fn() }))
const groupsAPI = vi.hoisted(() => ({ getAllIncludingInactive: vi.fn() }))
const accountsAPI = vi.hoisted(() => ({ list: vi.fn(), getById: vi.fn() }))
vi.mock('@/api/admin/channels', () => ({ default: channelsAPI }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/accounts', () => ({ default: accountsAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: vi.fn() }), { getState: () => ({ showToast: vi.fn() }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
}
const group = { id: 2, name: 'OpenAI group', platform: 'openai' }
const channel = { id: 1, name: 'Existing', description: '', status: 'active', billing_model_source: 'channel_mapped', restrict_models: false, group_ids: [2], model_pricing: [], model_mapping: {}, features_config: {}, apply_pricing_to_account_stats: false, account_stats_pricing_rules: [], created_at: '2026-01-01', updated_at: '2026-01-01' }

beforeEach(() => {
  vi.clearAllMocks()
  channelsAPI.list.mockResolvedValue({ items: [channel], total: 1 })
  channelsAPI.getById.mockResolvedValue(channel)
  channelsAPI.create.mockResolvedValue(channel)
  channelsAPI.update.mockResolvedValue(channel)
  groupsAPI.getAllIncludingInactive.mockResolvedValue([group])
  accountsAPI.list.mockResolvedValue({ items: [{ id: 999, name: 'Remote stats account', platform: 'openai', type: 'apikey' }], total: 1 })
  accountsAPI.getById.mockResolvedValue({ id: 999, name: 'Remote stats account' })
})

describe('structured channel editor', () => {
  it('submits pricing, mappings and groups without collapsing null and zero prices', async () => {
    const user = userEvent.setup()
    render(<ChannelsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'Create channel' }))
    await user.type(screen.getByLabelText(/Name/), 'Typed channel')
    await user.click(screen.getByLabelText('OpenAI group'))
    await user.click(screen.getByRole('button', { name: 'Add pricing rule' }))
    await user.type(screen.getByLabelText('Models'), 'gpt-5{Enter}gpt-5-mini')
    await user.type(screen.getByLabelText('Input price / token'), '0')
    await user.click(screen.getByRole('button', { name: 'Add mapping' }))
    await user.type(screen.getByLabelText('Source 1'), 'public-model')
    await user.type(screen.getByLabelText('Target 1'), 'upstream-model')
    await user.click(screen.getByRole('button', { name: 'Save channel' }))
    await waitFor(() => expect(channelsAPI.create).toHaveBeenCalled())
    const payload = channelsAPI.create.mock.calls[0][0]
    expect(payload.group_ids).toEqual([2])
    expect(payload.model_pricing[0]).toMatchObject({ platform: 'openai', models: ['gpt-5', 'gpt-5-mini'], input_price: 0, output_price: null })
    expect(payload.model_mapping).toEqual({ openai: { 'public-model': 'upstream-model' } })
  })

  it('preserves unmanaged feature configuration when editing a full channel', async () => {
    channelsAPI.getById.mockResolvedValue({ ...channel, features_config: { future_feature: { enabled: true }, web_search_emulation: { openai: true } } })
    const user = userEvent.setup()
    render(<ChannelsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const name = await screen.findByLabelText(/Name/)
    await waitFor(() => expect(name).toHaveValue('Existing'))
    await user.clear(name); await user.type(name, 'Renamed')
    await user.click(screen.getByRole('button', { name: 'Save channel' }))
    await waitFor(() => expect(channelsAPI.update).toHaveBeenCalled())
    expect(channelsAPI.update.mock.calls[0][1]).toMatchObject({ name: 'Renamed', features_config: { future_feature: { enabled: true }, web_search_emulation: { openai: true } } })
  })

  it('rolls back an optimistic status change when the update fails', async () => {
    channelsAPI.update.mockRejectedValue(new Error('write failed'))
    const user = userEvent.setup()
    render(<ChannelsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('switch', { name: 'Status for Existing' }))
    await waitFor(() => expect(channelsAPI.update).toHaveBeenCalledWith(1, { status: 'disabled' }))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Status for Existing' })).toHaveAttribute('aria-checked', 'true'))
  })

  it('looks up reference prices without turning unavailable values into free prices', async () => {
    channelsAPI.getModelDefaultPricing.mockResolvedValue({ model: 'gpt-5', matched_model: 'gpt-5', platform: 'openai', status: 'manual_required', source: 'none', reason_code: 'exact_price_unavailable', pricing: null })
    const user = userEvent.setup()
    render(<ChannelsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'Create channel' }))
    await user.type(screen.getByLabelText(/Name/), 'Reference channel')
    await user.click(screen.getByLabelText('OpenAI group'))
    await user.click(screen.getByRole('button', { name: 'Add pricing rule' }))
    await user.type(screen.getByLabelText('Models'), 'gpt-5')
    await user.type(screen.getByLabelText('Reference model'), 'gpt-5')
    await user.click(screen.getByRole('button', { name: 'Look up reference' }))
    expect(await screen.findByText(/Manual pricing is required/)).toBeInTheDocument()
    expect(channelsAPI.getModelDefaultPricing).toHaveBeenCalledWith('openai', 'gpt-5')
    expect(screen.queryByRole('button', { name: 'Apply reference' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Input price / token')).toHaveValue(null)
  })

  it('rejects cross-rule wildcard conflicts before writing', async () => {
    const user = userEvent.setup()
    render(<ChannelsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'Create channel' }))
    await user.type(screen.getByLabelText(/Name/), 'Conflict channel')
    await user.click(screen.getByLabelText('OpenAI group'))
    await user.click(screen.getByRole('button', { name: 'Add pricing rule' }))
    await user.type(screen.getByLabelText('Models'), 'gpt-*')
    await user.click(screen.getByRole('button', { name: 'Add pricing rule' }))
    await user.type(screen.getAllByLabelText('Models')[1], 'gpt-5')
    await user.click(screen.getByRole('button', { name: 'Save channel' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/conflict across pricing rules/i)
    expect(channelsAPI.create).not.toHaveBeenCalled()
  })

  it('resolves account statistics rules through remote account search', async () => {
    const user = userEvent.setup()
    render(<ChannelsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'Create channel' }))
    await user.type(screen.getByLabelText(/Name/), 'Stats channel')
    await user.click(screen.getByLabelText('OpenAI group'))
    await user.click(screen.getByRole('button', { name: 'Add account statistics rule' }))
    await user.type(screen.getByLabelText('Models'), 'gpt-5')
    await user.type(screen.getByLabelText('Search rule accounts'), 'needle')
    await waitFor(() => expect(accountsAPI.list).toHaveBeenCalledWith(1, 50, { search: 'needle' }, expect.anything()))
    await user.click(await screen.findByRole('button', { name: /Remote stats account/ }))
    expect(screen.getAllByText('Remote stats account').length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'Save channel' }))
    await waitFor(() => expect(channelsAPI.create).toHaveBeenCalled())
    expect(channelsAPI.create.mock.calls[0][0].account_stats_pricing_rules[0].account_ids).toEqual([999])
  })

  it('rejects per-request pricing without a price or interval before writing', async () => {
    const user = userEvent.setup()
    render(<ChannelsPage />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'Create channel' }))
    await user.type(screen.getByLabelText(/Name/), 'Invalid pricing')
    await user.click(screen.getByLabelText('OpenAI group'))
    await user.click(screen.getByRole('button', { name: 'Add pricing rule' }))
    await user.type(screen.getByLabelText('Models'), 'gpt-5')
    await user.click(screen.getByRole('button', { name: 'Token' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Billing mode' })).getByRole('button', { name: 'Per request' }))
    await user.click(screen.getByRole('button', { name: 'Save channel' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/require a price or token interval/i)
    expect(channelsAPI.create).not.toHaveBeenCalled()
  })
})
