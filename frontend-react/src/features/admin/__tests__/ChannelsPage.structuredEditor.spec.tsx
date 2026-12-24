import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn>; showError: ReturnType<typeof vi.fn>; showSuccess: ReturnType<typeof vi.fn>; showWarning: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: toast, showError: toast, showSuccess: toast, showWarning: toast }), { getState: () => ({ showToast: toast, showError: toast, showSuccess: toast, showWarning: toast }) }) }))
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

  it.each([
    ['no associated groups', true, 'admin.channels.noGroupsSelected'],
  ] as const)('rejects %s before any channel write', async (_label, choosePlatform, message) => {
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'admin.channels.createChannel' }))
    if (choosePlatform) {
      await user.click(await screen.findByLabelText(/admin.groups.platforms.openai/))
      await user.type(screen.getByRole('textbox', { name: 'admin.channels.form.name' }), 'Missing groups')
    }
    await user.click(screen.getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining(message)))
    expect(channelsAPI.create).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'admin.channels.createChannel' })).toBeInTheDocument()
  })

  it('uses native required-field validation for a blank name without writing', async () => {
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'admin.channels.createChannel' }))
    const name = screen.getByRole('textbox', { name: 'admin.channels.form.name' })
    expect(name).toBeRequired()
    expect(name).toBeInvalid()
    await user.click(screen.getByRole('button', { name: 'common.create' }))
    expect(channelsAPI.create).not.toHaveBeenCalled()
    expect(name).toBeInvalid()
  })

  it('rejects duplicate mapping source patterns before writing', async () => {
    channelsAPI.getById.mockResolvedValue({ ...channel, model_mapping: { openai: { 'gpt-*': 'upstream-wildcard', 'gpt-5': 'upstream-exact' } } })
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    const name = await screen.findByRole('textbox', { name: 'admin.channels.form.name' })
    await waitFor(() => expect(name).toHaveValue('Existing'))
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining('admin.channels.mappingConflict')))
    expect(channelsAPI.update).not.toHaveBeenCalled()
    expect(channelsAPI.create).not.toHaveBeenCalled()
  })

  it('keeps the editor and input after a failed create and ignores a duplicate pending submit', async () => {
    const pending = deferredChannel()
    channelsAPI.create.mockReturnValueOnce(pending.promise)
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'admin.channels.createChannel' }))
    await user.type(screen.getByRole('textbox', { name: 'admin.channels.form.name' }), 'Retry channel')
    await chooseOpenAIGroup(user)
    const create = screen.getByRole('button', { name: 'common.create' })
    const form = document.getElementById('channel-form')!
    fireEvent.submit(form)
    expect(create).toBeDisabled()
    fireEvent.submit(form)
    expect(channelsAPI.create).toHaveBeenCalledTimes(1)
    await act(async () => { pending.reject(new Error('create unavailable')); await Promise.resolve() })
    await waitFor(() => expect(toast).toHaveBeenCalledWith('create unavailable'))
    const dialog = screen.getByRole('dialog', { name: 'admin.channels.createChannel' })
    expect(within(dialog).getByLabelText('admin.channels.form.name')).toHaveValue('Retry channel')
    expect(dialog).toBeInTheDocument()
  })

  it('persists billing basis and model restriction without discarding zero prices', async () => {
    channelsAPI.getById.mockResolvedValue({ ...channel, restrict_models: true, billing_model_source: 'requested', model_pricing: [{ platform: 'openai', models: ['gpt-5'], billing_mode: 'token', input_price: 0, output_price: 0.000002 }] })
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    const name = await screen.findByRole('textbox', { name: 'admin.channels.form.name' })
    await waitFor(() => expect(name).toHaveValue('Existing'))
    expect(screen.getByRole('checkbox', { name: /admin.channels.form.restrictModels/ })).toBeChecked()
    expect(within(screen.getByRole('dialog')).getAllByRole('combobox').at(-1)).toHaveTextContent('admin.channels.form.billingModelSourceRequested')
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(channelsAPI.update).toHaveBeenCalledWith(1, expect.objectContaining({ restrict_models: true, billing_model_source: 'requested' })))
    expect(channelsAPI.update.mock.calls[0][1].model_pricing[0]).toMatchObject({ input_price: 0, output_price: 0.000002 })
  })

  it('cancels deletion without writing, then removes only the confirmed channel', async () => {
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'common.delete' }))
    let confirmation = screen.getByRole('dialog', { name: 'admin.channels.deleteChannel' })
    expect(confirmation).toHaveTextContent('Existing')
    await user.click(within(confirmation).getByRole('button', { name: 'common.cancel' }))
    expect(channelsAPI.remove).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'common.delete' }))
    confirmation = screen.getByRole('dialog', { name: 'admin.channels.deleteChannel' })
    await user.click(within(confirmation).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(channelsAPI.remove).toHaveBeenCalledExactlyOnceWith(1))
    await waitFor(() => expect(channelsAPI.list).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('dialog', { name: 'admin.channels.deleteChannel' })).not.toBeInTheDocument()
  })

  it('retains the channel and confirmation when deletion fails', async () => {
    channelsAPI.remove.mockRejectedValueOnce(new Error('delete unavailable'))
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'common.delete' }))
    await user.click(within(screen.getByRole('dialog', { name: 'admin.channels.deleteChannel' })).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('delete unavailable'))
    expect(screen.getByText('Existing')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'admin.channels.deleteChannel' })).toBeInTheDocument()
    expect(channelsAPI.list).toHaveBeenCalledTimes(1)
  })

  it('syncs latest models, reports already-covered models and surfaces sync failures without duplicating cards', async () => {
    const user = userEvent.setup()
    const reference = {
      model: 'gpt-6', matched_model: 'gpt-6', platform: 'openai', status: 'priced', source: 'release_catalog', reason_code: '',
      pricing: {
        platform: 'openai', models: ['gpt-6'], billing_mode: 'token', input_price: 2e-6, output_price: 10e-6,
        cache_write_price: 2.5e-6, cache_write_1h_price: null, cache_read_price: 2e-7, fast_multiplier: null,
        flex_multiplier: null, reasoning_effort_multipliers: null, image_input_price: null, image_output_price: null,
        per_request_price: null, intervals: [],
      },
    }
    channelsAPI.syncPricingModels.mockResolvedValueOnce({ platform: 'openai', refresh_status: 'stale', catalog_version: 'v1', warning_code: 'CATALOG_REFRESH_FAILED', models: [reference] })
    channelsAPI.syncPricingModels.mockResolvedValueOnce({ platform: 'openai', refresh_status: 'fresh', catalog_version: 'v1', warning_code: '', models: [reference] })
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'admin.channels.createChannel' }))
    await user.type(screen.getByRole('textbox', { name: 'admin.channels.form.name' }), 'Sync channel')
    await chooseOpenAIGroup(user)
    await user.click(screen.getByRole('button', { name: 'admin.channels.form.syncLatestModels' }))
    await waitFor(() => expect(channelsAPI.syncPricingModels).toHaveBeenCalledWith('openai'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('admin.channels.form.syncModelsSuccess'))
    expect(toast).toHaveBeenCalledWith('admin.channels.form.syncModelsStaleCatalog')
    expect(screen.getAllByText('gpt-6').length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'admin.channels.form.syncLatestModels' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('admin.channels.form.syncModelsAlreadyUpToDate'))
    channelsAPI.syncPricingModels.mockRejectedValueOnce({ response: { data: { detail: 'sync denied' } } })
    await user.click(screen.getByRole('button', { name: 'admin.channels.form.syncLatestModels' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('sync denied'))
  })
})

describe('channel list controls and edit interactions', () => {
  it('searches, filters, refreshes, sorts and paginates through the server query', async () => {
    channelsAPI.list.mockResolvedValue({ items: [channel], total: 45 })
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    const search = screen.getByPlaceholderText('admin.channels.searchChannels')
    fireEvent.input(search, { target: { value: '  needle  ' } })
    await waitFor(() => expect(channelsAPI.list.mock.calls.at(-1)?.[2]).toMatchObject({ search: '  needle  ' }), { timeout: 1500 })
    fireEvent.click(screen.getAllByRole('combobox')[0]!)
    fireEvent.click(await screen.findByRole('option', { name: 'admin.channels.statusDisabled' }))
    await waitFor(() => expect(channelsAPI.list.mock.calls.at(-1)?.[2]).toMatchObject({ status: 'disabled' }))
    fireEvent.click(screen.getByTitle('common.refresh'))
    await waitFor(() => expect(channelsAPI.list.mock.calls.length).toBeGreaterThanOrEqual(3))
    const pageTwo = (await screen.findAllByRole('button', { name: 'Go to page 2' }))[0]!
    await user.click(pageTwo)
    await waitFor(() => expect(channelsAPI.list.mock.calls.at(-1)?.[0]).toBe(2))
    const sortHeader = screen.getByRole('columnheader', { name: /admin\.channels\.columns\.name/ })
    fireEvent.click(sortHeader)
    await waitFor(() => expect(channelsAPI.list.mock.calls.at(-1)?.[2]).toMatchObject({ sort_by: 'name' }))
    expect(toast).not.toHaveBeenCalled()
  })

  it('edits channel details, toggles feature config, removes mappings and manages stats rules', async () => {
    const rich = {
      ...channel, description: 'Channel description', group_ids: [2, 4], model_mapping: { openai: { 'src-model': 'dst-model' } },
      model_pricing: [{ platform: 'openai', models: ['gpt-5'], billing_mode: 'token', input_price: 1e-6, output_price: 2e-6 }],
      features_config: { web_search_emulation: { openai: true }, codex_image_generation_bridge: { openai: true }, future: { enabled: true } },
      account_stats_pricing_rules: [{ name: 'Rule A', group_ids: [2], account_ids: [999], pricing: [{ platform: 'openai', models: ['gpt-5'], billing_mode: 'token', input_price: 1e-6, output_price: 2e-6 }] }],
      apply_pricing_to_account_stats: false,
    }
    channelsAPI.getById.mockResolvedValue(rich)
    groupsAPI.getAll.mockResolvedValue([group, creatableGroup, { id: 4, name: 'Claude group', platform: 'anthropic' }])
    groupsAPI.getAllIncludingInactive.mockResolvedValue([group, creatableGroup, { id: 4, name: 'Claude group', platform: 'anthropic' }])
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    const name = await screen.findByRole('textbox', { name: 'admin.channels.form.name' })
    await waitFor(() => expect(name).toHaveValue('Existing'))
    const desc = screen.getByPlaceholderText('admin.channels.form.descriptionPlaceholder')
    await user.clear(desc)
    await user.type(desc, 'Updated description')
    await user.click(screen.getByRole('tab', { name: 'admin.groups.platforms.anthropic' }))
    const bedrockLabel = screen.getByText('admin.channels.form.bedrockCCCompat')
    const bedrockSwitch = bedrockLabel.closest('div')!.parentElement!.querySelector('[role="switch"]') as HTMLElement
    await user.click(bedrockSwitch)
    await user.click(screen.getByRole('tab', { name: 'admin.groups.platforms.openai' }))
    const codexLabel = screen.getByText('admin.channels.form.codexImageGenerationBridge')
    const codexSwitch = codexLabel.closest('div')!.parentElement!.querySelector('[role="switch"]') as HTMLElement
    await user.click(codexSwitch)
    const source = screen.getByDisplayValue('src-model')
    const mappingRow = source.closest('div') as HTMLElement
    await user.click(within(mappingRow).getByRole('button'))
    expect(screen.queryByDisplayValue('src-model')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'common.add admin.channels.form.modelMapping' }))
    await user.type(screen.getByPlaceholderText('admin.channels.form.mappingTarget'), 'new-target')
    const ruleName = screen.getByPlaceholderText('admin.channels.form.ruleName')
    await user.type(ruleName, ' Updated')
    const removeAccount = screen.getByText(/Remote stats account/).parentElement!.querySelector('button')!
    await user.click(removeAccount)
    expect(screen.queryByText(/Remote stats account/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'common.add admin.channels.form.accountStatsPricingRules' }))
    const ruleContainer = ruleName.closest('.rounded-lg') as HTMLElement
    await user.click(within(ruleContainer).getByRole('button', { name: 'common.delete' }))
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(channelsAPI.update).toHaveBeenCalled())
    const payload = channelsAPI.update.mock.calls[0]![1]
    expect(payload.description).toBe('Updated description')
    expect(payload.model_mapping).toEqual({ openai: { 'model-1': 'new-target' } })
    expect(payload.features_config).toMatchObject({ future: { enabled: true }, codex_image_generation_bridge: { openai: false }, bedrock_cc_compat: true })
  })

  it('sends an empty description when an edit clears it', async () => {
    const user = userEvent.setup()
    channelsAPI.getById.mockResolvedValue({ ...channel, description: 'Old description' })
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    const desc = await screen.findByPlaceholderText('admin.channels.form.descriptionPlaceholder')
    await waitFor(() => expect(desc).toHaveValue('Old description'))
    await user.clear(desc)
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(channelsAPI.update).toHaveBeenCalled())
    expect(channelsAPI.update.mock.calls[0]![1].description).toBe('')
  })
  it('adds a composite platform, selects a supplier and supports basic-form toggles', async () => {
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'admin.channels.createChannel' }))
    await user.type(screen.getByRole('textbox', { name: 'admin.channels.form.name' }), 'Composite channel')
    const compositeCheckbox = screen.getAllByRole('checkbox').find((box) => box.closest('label')?.textContent?.includes('admin.groups.platforms.composite')) as HTMLElement
    await user.click(compositeCheckbox)
    await user.click(await screen.findByRole('tab', { name: 'admin.groups.platforms.composite' }))
    expect(screen.getByText('admin.channels.form.groups')).toBeInTheDocument()
    const dialog = screen.getByRole('dialog', { name: 'admin.channels.createChannel' })
    const supplierLabel = within(dialog).getByText('billingRates.editor.choosePlatform')
    const supplierCombobox = supplierLabel.parentElement!.querySelector('[role="combobox"]') as HTMLElement
    await user.click(supplierCombobox)
    const options = await screen.findAllByRole('option')
    await user.click(options.find((option) => option.textContent?.includes('OpenAI')) ?? options[0]!)
    const basics = within(dialog)
    const applyText = basics.getByText('admin.channels.form.applyPricingToAccountStats')
    const basicSwitch = applyText.closest('div')!.parentElement!.querySelector('[role="switch"]') as HTMLElement
    await user.click(basicSwitch)
    await user.click(screen.getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining('admin.channels.noGroupsSelected')))
    expect(channelsAPI.create).not.toHaveBeenCalled()
  })

  it('splits multi-model pricing rules, resolves references after failures and removes card rules', async () => {
    const priced = (model: string) => ({
      model, matched_model: model, platform: 'openai', status: 'priced', source: 'release_catalog', reason_code: '',
      pricing: {
        platform: 'openai', models: [model], billing_mode: 'token', input_price: 1e-6, output_price: 2e-6,
        cache_write_price: null, cache_write_1h_price: null, cache_write_12h_price: null, cache_read_price: null,
        fast_multiplier: null, flex_multiplier: null, reasoning_effort_multipliers: null, image_input_price: null,
        image_output_price: null, per_request_price: null, intervals: [],
      },
    })
    channelsAPI.getModelDefaultPricing.mockImplementation(async (platform: string, model: string) => {
      if (model === 'm3') throw new Error('lookup unavailable')
      return priced(model)
    })
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Existing')
    await user.click(screen.getByRole('button', { name: 'admin.channels.createChannel' }))
    await user.type(screen.getByRole('textbox', { name: 'admin.channels.form.name' }), 'Split channel')
    await chooseOpenAIGroup(user)
    await user.click(screen.getByRole('button', { name: 'common.add admin.channels.form.modelPricing' }))
    const modelsInput = await screen.findByPlaceholderText('admin.channels.form.modelsPlaceholder')
    fireEvent.paste(modelsInput, { clipboardData: { getData: () => 'm1\nm2\nm3' } })
    await waitFor(() => expect(channelsAPI.getModelDefaultPricing).toHaveBeenCalledWith('openai', 'm2'))
    expect(channelsAPI.getModelDefaultPricing).toHaveBeenCalledWith('openai', 'm3')
    expect(await screen.findAllByText('m2')).not.toHaveLength(0)
    expect(screen.getAllByText('m3').length).toBeGreaterThan(0)
    const m3Card = screen.getAllByText('m3').map(element => element.closest('.rounded-lg.border')).find(Boolean) as HTMLElement
    fireEvent.click(within(m3Card).getAllByRole('button')[0]!)
    await waitFor(() => expect(screen.queryByText('m3')).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'common.add admin.channels.form.accountStatsPricingRules' }))
    await user.click(screen.getByRole('button', { name: 'common.add admin.channels.form.ruleModelPricing' }))
    const ruleInputs = screen.getAllByPlaceholderText('admin.channels.form.modelsPlaceholder')
    const ruleModelsInput = ruleInputs[ruleInputs.length - 1]!
    fireEvent.paste(ruleModelsInput, { clipboardData: { getData: () => 'r1\nr2' } })
    await waitFor(() => expect(channelsAPI.getModelDefaultPricing).toHaveBeenCalledWith('openai', 'r2'))
    expect(await screen.findAllByText('r2')).not.toHaveLength(0)
    const r2Card = screen.getAllByText('r2').map(element => element.closest('.rounded-lg.border')).find(Boolean) as HTMLElement
    fireEvent.click(within(r2Card).getAllByRole('button')[0]!)
    await waitFor(() => expect(screen.queryByText('r2')).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(channelsAPI.create).toHaveBeenCalled())
    expect(channelsAPI.create.mock.calls[0]![0].model_pricing).toEqual(expect.arrayContaining([
      expect.objectContaining({ models: ['m1'] }),
      expect.objectContaining({ models: ['m2'], input_price: 1e-6 }),
    ]))
    expect(channelsAPI.create.mock.calls[0]![0].account_stats_pricing_rules[0].pricing).toEqual(expect.arrayContaining([
      expect.objectContaining({ models: ['r1'] }),
    ]))
  })
})

function deferredChannel() {
  let resolve!: (value: unknown) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
