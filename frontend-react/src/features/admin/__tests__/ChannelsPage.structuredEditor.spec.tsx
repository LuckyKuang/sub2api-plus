import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ChannelsView from '../ChannelsView'

const channelsAPI = vi.hoisted(() => ({ list: vi.fn(), getById: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), syncPricingModels: vi.fn(), getModelDefaultPricing: vi.fn() }))
const groupsAPI = vi.hoisted(() => ({ getAll: vi.fn(), getAllIncludingInactive: vi.fn() }))
const accountsAPI = vi.hoisted(() => ({ list: vi.fn(), getById: vi.fn() }))
vi.mock('@/api/admin/channels', () => ({ default: channelsAPI }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/accounts', () => ({ default: accountsAPI }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn>; showError: ReturnType<typeof vi.fn>; showSuccess: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: toast, showError: toast, showSuccess: toast }), { getState: () => ({ showToast: toast, showError: toast, showSuccess: toast }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  return <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider></MemoryRouter>
}
const group = { id: 2, name: 'OpenAI group', platform: 'openai' }
const creatableGroup = { id: 3, name: 'New OpenAI group', platform: 'openai' }
const channel = { id: 1, name: 'Existing', description: '', status: 'active', billing_model_source: 'channel_mapped', restrict_models: false, group_ids: [2], model_pricing: [], model_mapping: {}, features_config: {}, apply_pricing_to_account_stats: false, account_stats_pricing_rules: [], created_at: '2026-01-01', updated_at: '2026-01-01' }

beforeEach(() => {
  vi.clearAllMocks()
  channelsAPI.list.mockResolvedValue({ items: [channel], total: 1 })
  channelsAPI.getById.mockResolvedValue(channel)
  channelsAPI.create.mockResolvedValue(channel)
  channelsAPI.update.mockResolvedValue(channel)
  groupsAPI.getAll.mockResolvedValue([group, creatableGroup])
  groupsAPI.getAllIncludingInactive.mockResolvedValue([group, creatableGroup])
  accountsAPI.list.mockResolvedValue({ items: [{ id: 999, name: 'Remote stats account', platform: 'openai', type: 'apikey' }], total: 1 })
  accountsAPI.getById.mockResolvedValue({ id: 999, name: 'Remote stats account' })
})

async function chooseOpenAIGroup(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByLabelText(/admin.groups.platforms.openai/))
  await user.click(screen.getByRole('tab', { name: 'admin.groups.platforms.openai' }))
  const groupChoice = await screen.findByLabelText(/New OpenAI group/)
  await user.click(groupChoice)
  expect(groupChoice).toBeChecked()
}

describe('structured channel editor', () => {
  it('submits pricing, mappings and groups without collapsing null and zero prices', async () => {
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'admin.channels.createChannel' }))
    await user.type(screen.getByRole('textbox', { name: 'admin.channels.form.name' }), 'Typed channel')
    await chooseOpenAIGroup(user)
    await user.click(screen.getByRole('button', { name: 'common.add admin.channels.form.modelPricing' }))
    await user.type(screen.getByPlaceholderText('admin.channels.form.modelsPlaceholder'), 'gpt-5{Enter}gpt-5-mini{Enter}')
    await user.type(screen.getAllByRole('spinbutton')[0], '0')
    await user.click(screen.getByRole('button', { name: 'common.add admin.channels.form.modelMapping' }))
    const source = screen.getByRole('textbox', { name: 'admin.channels.form.mappingSource' })
    fireEvent.blur(source, { target: { value: 'public-model' } })
    await user.type(screen.getByRole('textbox', { name: 'admin.channels.form.mappingTarget' }), 'upstream-model')
    await user.click(screen.getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(channelsAPI.create).toHaveBeenCalled())
    const payload = channelsAPI.create.mock.calls[0][0]
    expect(payload.group_ids).toEqual([3])
    expect(payload.model_pricing[0]).toMatchObject({ platform: 'openai', models: ['gpt-5', 'gpt-5-mini'], input_price: 0, output_price: null })
    expect(payload.model_mapping).toEqual({ openai: { 'public-model': 'upstream-model' } })
  })

  it('preserves unmanaged feature configuration when editing a full channel', async () => {
    channelsAPI.getById.mockResolvedValue({ ...channel, features_config: { future_feature: { enabled: true }, web_search_emulation: { openai: true } } })
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    const name = await screen.findByRole('textbox', { name: 'admin.channels.form.name' })
    await waitFor(() => expect(name).toHaveValue('Existing'))
    await user.clear(name); await user.type(name, 'Renamed')
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(channelsAPI.update).toHaveBeenCalled())
    expect(channelsAPI.update.mock.calls[0][1]).toMatchObject({ name: 'Renamed', features_config: { future_feature: { enabled: true }, web_search_emulation: { openai: true } } })
  })

  it('rolls back an optimistic status change when the update fails', async () => {
    channelsAPI.update.mockRejectedValue(new Error('write failed'))
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    const status = screen.getByRole('switch', { name: 'admin.channels.form.status Existing' })
    await user.click(status)
    await waitFor(() => expect(channelsAPI.update).toHaveBeenCalledWith(1, { status: 'disabled' }))
    await waitFor(() => expect(status).toHaveAttribute('aria-checked', 'true'))
    expect(toast).toHaveBeenCalledWith('admin.channels.updateError')
  })

  it('looks up reference prices without turning unavailable values into free prices', async () => {
    channelsAPI.getModelDefaultPricing.mockResolvedValue({ model: 'gpt-5', matched_model: 'gpt-5', platform: 'openai', status: 'manual_required', source: 'none', reason_code: 'exact_price_unavailable', pricing: null })
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'admin.channels.createChannel' }))
    await user.type(screen.getByRole('textbox', { name: 'admin.channels.form.name' }), 'Reference channel')
    await chooseOpenAIGroup(user)
    await user.click(screen.getByRole('button', { name: 'common.add admin.channels.form.modelPricing' }))
    await user.type(screen.getByPlaceholderText('admin.channels.form.modelsPlaceholder'), 'gpt-5{Enter}')
    expect(await screen.findByText('admin.channels.form.pricingLookupManualRequired')).toBeInTheDocument()
    expect(channelsAPI.getModelDefaultPricing).toHaveBeenCalledWith('openai', 'gpt-5')
    expect(screen.queryByRole('button', { name: 'Apply reference' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('spinbutton')[0]).toHaveValue(null)
  })

  it('rejects cross-rule wildcard conflicts before writing', async () => {
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'admin.channels.createChannel' }))
    await user.type(screen.getByRole('textbox', { name: 'admin.channels.form.name' }), 'Conflict channel')
    await chooseOpenAIGroup(user)
    await user.click(screen.getByRole('button', { name: 'common.add admin.channels.form.modelPricing' }))
    await user.type(screen.getByPlaceholderText('admin.channels.form.modelsPlaceholder'), 'gpt-*')
    await user.click(screen.getByRole('button', { name: 'common.add admin.channels.form.modelPricing' }))
    await user.type(screen.getByPlaceholderText('admin.channels.form.modelsPlaceholder'), 'gpt-5')
    await user.click(screen.getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('admin.channels.modelConflict'))
    expect(channelsAPI.create).not.toHaveBeenCalled()
  })

  it('resolves account statistics rules through remote account search', async () => {
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'admin.channels.createChannel' }))
    await user.type(screen.getByRole('textbox', { name: 'admin.channels.form.name' }), 'Stats channel')
    await chooseOpenAIGroup(user)
    await user.click(screen.getByRole('button', { name: 'common.add admin.channels.form.accountStatsPricingRules' }))
    await user.click(screen.getByRole('button', { name: 'common.add admin.channels.form.ruleModelPricing' }))
    await user.type(screen.getByPlaceholderText('admin.channels.form.modelsPlaceholder'), 'gpt-5')
    await user.type(screen.getByRole('textbox', { name: 'admin.channels.form.searchAccountPlaceholder' }), 'needle')
    await waitFor(() => expect(accountsAPI.list).toHaveBeenCalledWith(1, 20, { platform: 'openai', search: 'needle' }, expect.anything()))
    await user.click(await screen.findByRole('button', { name: /Remote stats account/ }))
    expect(screen.getAllByText(/Remote stats account/).length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(channelsAPI.create).toHaveBeenCalled())
    expect(channelsAPI.create.mock.calls[0][0].account_stats_pricing_rules[0].account_ids).toEqual([999])
  })

  it('rejects per-request pricing without a price or interval before writing', async () => {
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'admin.channels.createChannel' }))
    await user.type(screen.getByRole('textbox', { name: 'admin.channels.form.name' }), 'Invalid pricing')
    await chooseOpenAIGroup(user)
    await user.click(screen.getByRole('button', { name: 'common.add admin.channels.form.modelPricing' }))
    await user.type(screen.getByPlaceholderText('admin.channels.form.modelsPlaceholder'), 'gpt-5{Enter}')
    const pricingCard = screen.getByText('gpt-5').closest('.collapsible-inner')!.parentElement as HTMLElement
    await user.click(screen.getByText('gpt-5'))
    await user.click(within(pricingCard).getAllByRole('combobox')[0])
    await user.click(await screen.findByRole('option', { name: 'admin.channels.billingMode.perRequest' }))
    await user.click(screen.getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('admin.channels.form.perRequestPriceRequired'))
    expect(channelsAPI.create).not.toHaveBeenCalled()
  })
})
