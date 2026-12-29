import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ChannelsView from '../ChannelsView'

const channelsAPI = vi.hoisted(() => ({ list: vi.fn(), getById: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), syncPricingModels: vi.fn(), getModelDefaultPricing: vi.fn() }))
const groupsAPI = vi.hoisted(() => ({ getAll: vi.fn(), getAllIncludingInactive: vi.fn() }))
const accountsAPI = vi.hoisted(() => ({ list: vi.fn(), getById: vi.fn() }))
const webConfig = vi.hoisted(() => ({ get: vi.fn() }))
const setups = vi.hoisted(() => [] as Record<string, any>[])
vi.mock('@/api/admin/channels', () => ({ default: channelsAPI }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/accounts', () => ({ default: accountsAPI }))
vi.mock('@/api/admin/settings', () => ({ default: { getWebSearchEmulationConfig: webConfig.get } }))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return { ...actual, useSetup: (setup: Parameters<typeof actual.useSetup>[0], props: unknown) => {
    const state = actual.useSetup(setup, props)
    setups.push(state)
    return state
  } }
})
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn>; showError: ReturnType<typeof vi.fn>; showSuccess: ReturnType<typeof vi.fn>; showWarning: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: toast, showError: toast, showSuccess: toast, showWarning: toast }), { getState: () => ({ showToast: toast, showError: toast, showSuccess: toast, showWarning: toast }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  return <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider></MemoryRouter>
}
const state = () => setups.filter(candidate => typeof candidate.loadChannels === 'function').at(-1)!
const groups = [
  { id: 11, name: 'Anthropic group', platform: 'anthropic', rate_multiplier: 1 },
  { id: 22, name: 'OpenAI group', platform: 'openai', rate_multiplier: 1 },
  { id: 33, name: 'OpenCode group', platform: 'opencode_go', rate_multiplier: 1 },
  { id: 44, name: 'TypeSafe group', platform: 'typesafe', rate_multiplier: 1 },
  { id: 55, name: 'Command Code group', platform: 'command_code', rate_multiplier: 1 },
  { id: 66, name: 'Cline group', platform: 'cline', rate_multiplier: 1 },
]
const pricedCard = (platform: string, model: string) => ({
  platform, models: [model], billing_mode: 'token', input_price: 2e-6, output_price: 10e-6,
  cache_write_price: 2.5e-6, cache_write_1h_price: null, cache_read_price: 2e-7, fast_multiplier: null,
  flex_multiplier: null, reasoning_effort_multipliers: null, image_input_price: null, image_output_price: null,
  per_request_price: null, intervals: [],
})
const reference = (platform: string, model: string) => ({
  model, matched_model: model, platform, status: 'priced', source: 'release_catalog', reason_code: '', pricing: pricedCard(platform, model),
})
const makeChannel = (features: Record<string, unknown>, groupIds: number[] = [11, 22]) => ({
  id: 1, name: 'Bedrock relay', description: '', status: 'active',
  billing_model_source: 'channel_mapped', restrict_models: false,
  features_config: features, group_ids: groupIds, model_pricing: [], model_mapping: {},
  apply_pricing_to_account_stats: false, account_stats_pricing_rules: [],
  created_at: '2026-01-01', updated_at: '2026-01-01',
})
const platformLabel = (platform: string) =>
  Array.from(document.querySelectorAll('label')).find(item => item.textContent?.trim().endsWith(`admin.groups.platforms.${platform}`)) as HTMLElement

async function openDialog(platform?: string) {
  const user = userEvent.setup()
  render(<ChannelsView />, { wrapper })
  await waitFor(() => expect(channelsAPI.list).toHaveBeenCalled())
  await user.click(screen.getAllByRole('button', { name: 'admin.channels.createChannel' })[0]!)
  await screen.findByRole('dialog')
  if (platform) {
    await user.click(platformLabel(platform).querySelector('input[type="checkbox"]')!)
    await user.click(screen.getByRole('tab', { name: `admin.groups.platforms.${platform}` }))
  }
  return user
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  setups.length = 0
  channelsAPI.list.mockResolvedValue({ items: [], total: 0 })
  channelsAPI.getById.mockResolvedValue(makeChannel({}))
  channelsAPI.create.mockResolvedValue({})
  channelsAPI.update.mockResolvedValue({})
  channelsAPI.syncPricingModels.mockResolvedValue({ platform: 'openai', refresh_status: 'fresh', catalog_version: 'v1', warning_code: '', models: [] })
  groupsAPI.getAll.mockResolvedValue(groups)
  groupsAPI.getAllIncludingInactive.mockResolvedValue(groups)
  accountsAPI.list.mockResolvedValue({ items: [], total: 0 })
  webConfig.get.mockResolvedValue({ enabled: false, providers: [] })
})

describe('ChannelsView pricing sync and platform requirements', () => {
  // Failure/boundary: syncing an existing channel appends rules without rewriting the existing rule.
  it('editing an existing channel never rewrites existing rules', async () => {
    const existing = {
      ...makeChannel({}, [22]),
      id: 7, name: 'existing',
      model_pricing: [{ platform: 'openai', models: ['gpt-5.4'], billing_mode: 'token', input_price: 2.5e-6, output_price: 15e-6, cache_write_price: 3.125e-6, cache_write_1h_price: null, cache_read_price: 0.25e-6, fast_multiplier: null, flex_multiplier: null, reasoning_effort_multipliers: null, image_input_price: null, image_output_price: null, per_request_price: null, intervals: [], time_pricing: null }],
    }
    channelsAPI.list.mockResolvedValue({ items: [existing], total: 1 })
    channelsAPI.getById.mockResolvedValue(existing)
    channelsAPI.syncPricingModels.mockResolvedValue({ platform: 'openai', refresh_status: 'fresh', catalog_version: 'v1', warning_code: '', models: [reference('openai', 'gpt-6-sol'), reference('openai', 'gpt-6-luna')] })
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('existing')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await screen.findByRole('textbox', { name: 'admin.channels.form.name' })
    await user.click(screen.getByRole('tab', { name: 'admin.groups.platforms.openai' }))
    await user.click(screen.getByRole('button', { name: 'admin.channels.form.syncLatestModels' }))
    await waitFor(() => expect(channelsAPI.syncPricingModels).toHaveBeenCalledWith('openai'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('admin.channels.form.syncModelsSuccess'))
    expect(screen.getAllByDisplayValue('2.5').length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(channelsAPI.update).toHaveBeenCalled())
    const rules = channelsAPI.update.mock.calls[0]![1].model_pricing
    expect(rules).toHaveLength(3)
    expect(rules[0]).toMatchObject({ models: ['gpt-5.4'], input_price: 2.5e-6, output_price: 15e-6 })
    expect(rules.slice(1).map((rule: any) => rule.models[0])).toEqual(['gpt-6-sol', 'gpt-6-luna'])
  })

  // Success/side effect: manually added models query default pricing and expose the trusted source.
  it('shows the reference price source for a manually added model', async () => {
    channelsAPI.getModelDefaultPricing.mockResolvedValue(reference('openai', 'gpt-6-sol'))
    const user = await openDialog('openai')
    await user.click(screen.getByRole('button', { name: 'common.add admin.channels.form.modelPricing' }))
    await user.type(await screen.findByPlaceholderText('admin.channels.form.modelsPlaceholder'), 'gpt-6-sol{Enter}')
    await waitFor(() => expect(channelsAPI.getModelDefaultPricing).toHaveBeenCalledWith('openai', 'gpt-6-sol'))
    expect(await screen.findByTestId('pricing-lookup-source')).toHaveTextContent('admin.channels.form.pricingLookupSourceCatalog')
  })

  // Boundary: pricing model sync is offered only for platforms with a pricing catalog.
  it.each([
    ['openai', true],
    ['opencode_go', true],
    ['typesafe', true],
    ['command_code', false],
    ['cline', false],
  ] as const)('offers pricing model sync for %s only when its pricing catalog exists', async (platform, expected) => {
    await openDialog(platform)
    const buttons = screen.queryAllByRole('button', { name: /admin\.channels\.form\.(syncLatestModels|syncingModels)/ })
    expect(buttons).toHaveLength(expected ? 1 : 0)
    expect(channelsAPI.syncPricingModels).not.toHaveBeenCalled()
  })

  // Generation isolation: older channel list responses cannot replace the newest list.
  it('keeps the newest channel list when an older request resolves last', async () => {
    channelsAPI.list.mockResolvedValueOnce({ items: [], total: 0 })
    render(<ChannelsView />, { wrapper })
    await waitFor(() => expect(channelsAPI.list).toHaveBeenCalled())
    let resolveOlder!: (value: unknown) => void
    channelsAPI.list.mockReturnValueOnce(new Promise(resolve => { resolveOlder = resolve })).mockResolvedValueOnce({ items: [{ ...makeChannel({}), id: 2, name: 'newest channel' }], total: 1 })
    const st = state()
    const older = st.loadChannels()
    await st.loadChannels()
    expect(st.channels.value.map((channel: any) => channel.name)).toEqual(['newest channel'])
    expect(channelsAPI.list.mock.calls[1]![3].signal.aborted).toBe(true)
    await act(async () => { resolveOlder({ items: [{ ...makeChannel({}), id: 1, name: 'obsolete channel' }], total: 1 }); await older })
    expect(st.channels.value.map((channel: any) => channel.name)).toEqual(['newest channel'])
    expect(st.pagination.total).toBe(1)
    expect(st.loading.value).toBe(false)
  })

  // Boundary: search debounces and pagination resets on page-size, page and sort changes.
  it('debounces search and resets pagination on page size, page and sort changes', async () => {
    channelsAPI.list.mockResolvedValue({ items: [], total: 45 })
    render(<ChannelsView />, { wrapper })
    await waitFor(() => expect(channelsAPI.list).toHaveBeenCalledTimes(1))
    const st = state()
    const search = screen.getByPlaceholderText('admin.channels.searchChannels')
    fireEvent.input(search, { target: { value: '  relay  ' } })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 250)) })
    expect(channelsAPI.list).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(channelsAPI.list.mock.calls.at(-1)?.[2]).toMatchObject({ search: '  relay  ', sort_by: 'created_at', sort_order: 'desc' }), { timeout: 1500 })
    await act(async () => { st.handlePageChange(3); await Promise.resolve() })
    await waitFor(() => expect(channelsAPI.list.mock.calls.at(-1)?.[0]).toBe(3))
    await act(async () => { st.handlePageSizeChange(50); await Promise.resolve() })
    await waitFor(() => expect(channelsAPI.list.mock.calls.at(-1)?.[0]).toBe(1))
    expect(channelsAPI.list.mock.calls.at(-1)?.[1]).toBe(50)
    await act(async () => { st.handleSort('name', 'asc'); await Promise.resolve() })
    await waitFor(() => expect(channelsAPI.list.mock.calls.at(-1)?.[2]).toMatchObject({ sort_by: 'name', sort_order: 'asc' }))
  })
})

describe('ChannelsView Bedrock compatibility', () => {
  let stored: ReturnType<typeof makeChannel>[]

  beforeEach(() => {
    stored = []
    channelsAPI.list.mockImplementation(async () => ({ items: stored, total: stored.length }))
    channelsAPI.getById.mockImplementation(async () => stored[0]!)
    channelsAPI.create.mockImplementation(async (request: any) => {
      const channel = { ...makeChannel(request.features_config || {}), group_ids: request.group_ids || [], name: request.name }
      stored = [channel]
      return channel
    })
    channelsAPI.update.mockImplementation(async (_id: number, request: any) => {
      stored = [{ ...stored[0], ...request } as any]
      return stored[0]
    })
  })

  it.each([true, false])('creates and reopens a channel with compatibility %s', async enabled => {
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await waitFor(() => expect(channelsAPI.list).toHaveBeenCalled())
    await user.click(screen.getAllByRole('button', { name: 'admin.channels.createChannel' })[0]!)
    fireEvent.change(screen.getByRole('textbox', { name: 'admin.channels.form.name' }), { target: { value: 'Bedrock relay' } })
    await user.click(platformLabel('anthropic').querySelector('input[type="checkbox"]')!)
    await user.click(screen.getByRole('tab', { name: 'admin.groups.platforms.anthropic' }))
    const groupLabel = screen.getByText(/Anthropic group/).closest('label') as HTMLElement
    await user.click(groupLabel.querySelector('input[type="checkbox"]')!)
    const bedrockSwitch = () => {
      const label = screen.getByText('admin.channels.form.bedrockCCCompat')
      return label.closest('div')!.parentElement!.querySelector('[role="switch"]') as HTMLElement
    }
    if (enabled) await user.click(bedrockSwitch())
    await user.click(screen.getByRole('button', { name: 'common.create' }))
    await waitFor(() => expect(channelsAPI.create).toHaveBeenCalledOnce())
    expect(channelsAPI.create.mock.calls[0]![0].features_config.bedrock_cc_compat).toBe(enabled)
    await waitFor(() => expect(screen.getByText('Bedrock relay')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await screen.findByRole('textbox', { name: 'admin.channels.form.name' })
    await user.click(screen.getByRole('tab', { name: 'admin.groups.platforms.anthropic' }))
    expect(bedrockSwitch()).toHaveAttribute('aria-checked', String(enabled))
  })

  it('explicitly disables compatibility when the Anthropic section is removed', async () => {
    stored = [makeChannel({ bedrock_cc_compat: true, future_feature: { enabled: true } })]
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Bedrock relay')
    await user.click(screen.getByRole('button', { name: 'common.edit' }))
    await screen.findByRole('textbox', { name: 'admin.channels.form.name' })
    await user.click(platformLabel('anthropic').querySelector('input[type="checkbox"]')!)
    await user.click(screen.getByRole('button', { name: 'common.update' }))
    await waitFor(() => expect(channelsAPI.update).toHaveBeenCalledOnce())
    expect(channelsAPI.update.mock.calls[0]![1]).toMatchObject({
      group_ids: [22],
      features_config: { bedrock_cc_compat: false, future_feature: { enabled: true } },
    })
  })
})
