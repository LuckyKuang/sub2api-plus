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
const webConfig = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api/admin/channels', () => ({ default: channelsAPI }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
vi.mock('@/api/admin/accounts', () => ({ default: accountsAPI }))
vi.mock('@/api/admin/settings', () => ({ default: { getWebSearchEmulationConfig: webConfig.get } }))
vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn>; showError: ReturnType<typeof vi.fn>; showSuccess: ReturnType<typeof vi.fn>; showWarning: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: toast, showError: toast, showSuccess: toast, showWarning: toast }), { getState: () => ({ showToast: toast, showError: toast, showSuccess: toast, showWarning: toast }) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

function wrapper({ children }: { children: ReactNode }) {
  return <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider></MemoryRouter>
}
const editablePlatforms = ['anthropic', 'openai', 'command_code', 'opencode_go', 'minimax', 'zhipu']
const groups = [...editablePlatforms, 'gemini'].map((platform, index) => ({
  id: index + 1, platform, name: `${platform}-group`, rate_multiplier: 1,
}))
const initialDimensions = Object.fromEntries([...editablePlatforms, 'future_platform'].map(platform => [platform, true]))
function savedChannel() {
  return {
    id: 42, name: 'Search channel', description: '', status: 'active',
    billing_model_source: 'channel_mapped', restrict_models: false,
    group_ids: groups.map(group => group.id), model_pricing: [], model_mapping: {},
    features_config: {
      web_search_emulation: { ...initialDimensions },
      custom_feature: { retained: true },
    },
    apply_pricing_to_account_stats: false, account_stats_pricing_rules: [],
    created_at: '', updated_at: '',
  }
}
const visibleSearchSwitches = () => screen.queryAllByRole('switch', { name: 'admin.channels.form.webSearchEmulation' })

async function openEdit() {
  const user = userEvent.setup()
  render(<ChannelsView />, { wrapper })
  await screen.findByText('Search channel')
  await user.click(screen.getByRole('button', { name: 'common.edit' }))
  await screen.findByRole('textbox', { name: 'admin.channels.form.name' })
  return user
}
async function openTab(user: ReturnType<typeof userEvent.setup>, platform: string) {
  await user.click(screen.getByRole('tab', { name: `admin.groups.platforms.${platform}` }))
}
async function submit(user: ReturnType<typeof userEvent.setup>, button = 'common.update') {
  await user.click(screen.getByRole('button', { name: button }))
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  channelsAPI.list.mockResolvedValue({ items: [savedChannel()], total: 1 })
  channelsAPI.getById.mockResolvedValue(savedChannel())
  channelsAPI.create.mockResolvedValue({})
  channelsAPI.update.mockResolvedValue({})
  groupsAPI.getAll.mockResolvedValue(groups)
  groupsAPI.getAllIncludingInactive.mockResolvedValue(groups)
  accountsAPI.list.mockResolvedValue({ items: [], total: 0 })
  webConfig.get.mockResolvedValue({ enabled: true, providers: [{ name: 'test' }] })
})

describe('ChannelsView web search configuration', () => {
  it('offers Composite and every supported supplier in the channel editor', async () => {
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await screen.findByText('Search channel')
    await user.click(screen.getByRole('button', { name: 'admin.channels.createChannel' }))
    const labels = Array.from(document.querySelectorAll('label')).map(label => label.textContent || '')
    for (const supplier of ['composite', 'anthropic', 'gemini', 'openai', 'antigravity', 'grok', 'kimi', 'zhipu', 'deepseek', 'minimax', 'stepfun', 'opencode_go', 'typesafe', 'command_code', 'cline']) {
      expect(labels).toContainEqual(expect.stringContaining(`admin.groups.platforms.${supplier}`))
    }
  })

  it('round trips a Composite channel without supplier groups or merged prices', async () => {
    const compositeGroup = { id: 99, platform: 'composite', name: 'Composite-group', rate_multiplier: 1 }
    groupsAPI.getAll.mockResolvedValue([...groups, compositeGroup])
    groupsAPI.getAllIncludingInactive.mockResolvedValue([...groups, compositeGroup])
    const prices = ['openai', 'anthropic'].map((platform, i) => ({
      platform, models: [i === 0 ? 'gpt-native' : 'claude-native'], billing_mode: 'token',
      input_price: (i + 1) * 1e-6, output_price: (i + 1) * 5e-6,
      cache_write_price: null, cache_read_price: null, image_input_price: null,
      image_output_price: null, per_request_price: null, intervals: [], time_pricing: null,
    }))
    let saved: any = { ...savedChannel(), group_ids: [99], model_pricing: prices,
      model_mapping: { openai: { 'gpt-public': 'gpt-native' }, anthropic: { 'claude-public': 'claude-native' } } }
    channelsAPI.list.mockImplementation(async () => ({ items: [saved], total: 1 }))
    channelsAPI.getById.mockImplementation(async () => saved)
    channelsAPI.update.mockImplementation(async (_id: number, payload: any) => { saved = { ...saved, ...payload }; return saved })
    for (let round = 0; round < 2; round++) {
      const user = userEvent.setup()
      const view = render(<ChannelsView />, { wrapper })
      await screen.findByText('Search channel')
      await user.click(screen.getByRole('button', { name: 'common.edit' }))
      await screen.findByRole('textbox', { name: 'admin.channels.form.name' })
      expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
        'admin.channels.form.basicSettings', 'admin.groups.platforms.composite',
      ])
      await openTab(user, 'composite')
      await submit(user)
      await waitFor(() => expect(channelsAPI.update).toHaveBeenCalledTimes(round + 1))
      expect(saved.group_ids).toEqual([99])
      expect(saved.model_pricing).toHaveLength(2)
      expect(saved.model_pricing.map((p: any) => ({ platform: p.platform, models: p.models, input: p.input_price }))).toEqual(expect.arrayContaining([
        { platform: 'openai', models: ['gpt-native'], input: 1e-6 },
        { platform: 'anthropic', models: ['claude-native'], input: 2e-6 },
      ]))
      expect(saved.model_mapping).toEqual({ openai: { 'gpt-public': 'gpt-native' }, anthropic: { 'claude-public': 'claude-native' } })
      view.unmount()
    }
  })

  it.each(editablePlatforms)('saves an explicit %s disable without erasing other dimensions', async platform => {
    const user = await openEdit()
    await openTab(user, platform)
    const controls = visibleSearchSwitches()
    expect(controls).toHaveLength(1)
    expect(controls[0]).toHaveAttribute('aria-checked', 'true')
    await user.click(controls[0]!)
    expect(controls[0]).toHaveAttribute('aria-checked', 'false')
    await submit(user)
    await waitFor(() => expect(channelsAPI.update).toHaveBeenCalledOnce())
    expect(channelsAPI.update).toHaveBeenCalledWith(42, expect.objectContaining({
      features_config: expect.objectContaining({
        web_search_emulation: { ...initialDimensions, [platform]: false },
        custom_feature: { retained: true },
      }),
    }))
    expect(channelsAPI.create).not.toHaveBeenCalled()
  })

  it('writes false for a disabled platform section while retaining its other settings', async () => {
    const user = await openEdit()
    const label = Array.from(document.querySelectorAll('label')).find(item => item.textContent?.trim().endsWith('admin.groups.platforms.opencode_go')) as HTMLElement
    await user.click(label.querySelector('input[type="checkbox"]')!)
    await submit(user)
    await waitFor(() => expect(channelsAPI.update).toHaveBeenCalled())
    expect(channelsAPI.update).toHaveBeenCalledWith(42, expect.objectContaining({
      group_ids: expect.arrayContaining([1, 2, 3, 5, 6, 7]),
      features_config: expect.objectContaining({
        web_search_emulation: { ...initialDimensions, opencode_go: false },
        custom_feature: { retained: true },
      }),
    }))
    expect(channelsAPI.update.mock.calls[0][1].group_ids).toHaveLength(6)
  })

  it('keeps saved dimensions when the global switch hides the controls', async () => {
    webConfig.get.mockResolvedValue({ enabled: false, providers: [] })
    const user = await openEdit()
    await openTab(user, 'openai')
    expect(visibleSearchSwitches()).toHaveLength(0)
    await submit(user)
    await waitFor(() => expect(channelsAPI.update).toHaveBeenCalled())
    expect(channelsAPI.update).toHaveBeenCalledWith(42, expect.objectContaining({
      features_config: expect.objectContaining({
        web_search_emulation: initialDimensions,
        custom_feature: { retained: true },
      }),
    }))
  })

  it('does not offer emulation for a platform outside the editor capability list', async () => {
    const user = await openEdit()
    await openTab(user, 'gemini')
    expect(visibleSearchSwitches()).toHaveLength(0)
  })

  it('creates a channel with the selected platform and its search preference', async () => {
    channelsAPI.list.mockResolvedValue({ items: [], total: 0 })
    const user = userEvent.setup()
    render(<ChannelsView />, { wrapper })
    await waitFor(() => expect(channelsAPI.list).toHaveBeenCalled())
    await user.click(screen.getAllByRole('button', { name: 'admin.channels.createChannel' })[0]!)
    const dialog = await screen.findByRole('dialog')
    const name = screen.getByRole('textbox', { name: 'admin.channels.form.name' })
    fireEvent.change(name, { target: { value: 'New search channel' } })
    const platformLabel = Array.from(document.querySelectorAll('label')).find(item => item.textContent?.trim().endsWith('admin.groups.platforms.openai')) as HTMLElement
    await user.click(platformLabel.querySelector('input[type="checkbox"]')!)
    await openTab(user, 'openai')
    const groupLabel = within(dialog).getByText(/openai-group/).closest('label') as HTMLElement
    await user.click(groupLabel.querySelector('input[type="checkbox"]')!)
    const controls = visibleSearchSwitches()
    expect(controls).toHaveLength(1)
    await user.click(controls[0]!)
    await submit(user, 'common.create')
    await waitFor(() => expect(channelsAPI.create).toHaveBeenCalledOnce())
    expect(channelsAPI.create).toHaveBeenCalledWith(expect.objectContaining({
      name: 'New search channel', group_ids: [2],
      features_config: expect.objectContaining({ web_search_emulation: { openai: true } }),
    }))
    expect(channelsAPI.update).not.toHaveBeenCalled()
  })
})
