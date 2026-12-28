import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MonitorSettingsPanel from '../MonitorSettingsPanel'
import { renderUser } from '@/features/user/__tests__/helpers'
import type { MonitorConfig } from '@/api/channelMonitorV2'
import { useAppStore } from '@/stores/app'

const mocks = vi.hoisted(() => ({ getConfig: vi.fn(), updateConfig: vi.fn(), groups: vi.fn(), catalog: vi.fn() }))
vi.mock('@/api/channelMonitorV2', async importOriginal => ({ ...await importOriginal<typeof import('@/api/channelMonitorV2')>(), getConfig: mocks.getConfig, updateConfig: mocks.updateConfig, getModelCatalog: mocks.catalog }))
vi.mock('@/api/admin', async importOriginal => ({ ...await importOriginal<typeof import('@/api/admin')>(), adminAPI: { ...(await importOriginal<typeof import('@/api/admin')>()).adminAPI, groups: { getAllIncludingInactive: mocks.groups } } }))

function config(): MonitorConfig {
  return { version: 2, enabled: true, refresh_interval_seconds: 60, platforms: [{ platform: 'openai', enabled: false, models: ['gpt-4'] }, { platform: 'custom-provider', enabled: true, models: ['custom-model'] }], group_ids: [42], ignored_error_categories: [], health_thresholds: { minimum_sample: 70, warning_error_rate: .1, critical_error_rate: .3, target_ttft_ms: 1500, warning_ttft_ms: 2000, critical_ttft_ms: 5000, warning_cache_rate: .7, critical_cache_rate: .4, error_weight: .5, ttft_weight: .3, cache_weight: .2 } }
}
beforeEach(() => {
  vi.clearAllMocks()
  mocks.groups.mockResolvedValue([])
  mocks.catalog.mockResolvedValue({ config_version: 2, range: '30d', start: '', end: '', items: [] })
  mocks.updateConfig.mockImplementation(async value => ({ ...structuredClone(value), version: value.version + 1 }))
})
async function panel(value = config()) {
  mocks.getConfig.mockResolvedValue(value)
  const view = await renderUser(<MonitorSettingsPanel />)
  await screen.findByRole('button', { name: 'Save' })
  return view
}
async function add(u: ReturnType<typeof userEvent.setup>, platform: string) {
  await u.click(screen.getByTestId('open-add-platform'))
  await u.click(screen.getByRole('combobox'))
  await u.click(await screen.findByRole('option', { name: new RegExp(platform, 'i') }))
  await u.click(screen.getByTestId('add-platform'))
}
const save = () => screen.getAllByRole('button', { name: 'Save' })[0]

describe('MonitorSettingsPanel versioned persistence', () => {
  it('saves a complete normalized draft without mutating the original and reloads the returned version', async () => {
    const u = userEvent.setup(); const original = config()
    const view = await panel(original)
    expect(save()).toBeDisabled()
    await add(u, 'deepseek')
    fireEvent.click(document.querySelector('[data-mode="selected"]') as HTMLElement)
    await u.click(screen.getByTestId('open-model-picker'))
    await u.click(screen.getByRole('button', { name: /Bulk/ }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: ' deepseek-chat, deepseek-chat，DeepSeek-Chat\ncustom-id ' } })
    await u.click(screen.getByTestId('picker-apply'))
    await u.click(save())
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(1))
    expect(mocks.updateConfig).toHaveBeenCalledWith({ ...original, platforms: [
      { ...original.platforms[0], model_display_mode: 'selected', excluded_models: [] },
      { ...original.platforms[1], model_display_mode: 'selected', excluded_models: [] },
      { platform: 'deepseek', enabled: true, models: ['DeepSeek-Chat', 'custom-id', 'deepseek-chat'], model_display_mode: 'selected', excluded_models: [] },
    ] })
    expect(original.platforms).toHaveLength(2)
    await waitFor(() => expect(save()).toBeDisabled())
    const saved = await mocks.updateConfig.mock.results[0].value
    view.unmount()
    await panel(saved)
    fireEvent.click(document.querySelector('[data-platform="deepseek"]') as HTMLElement)
    expect(await screen.findByText('deepseek-chat')).toBeInTheDocument()
  })

  it('keeps the draft and original version after a transient failure and retries', async () => {
    const u = userEvent.setup(); await panel(); await add(u, 'minimax')
    const error = vi.spyOn(useAppStore.getState(), 'showError')
    mocks.updateConfig.mockRejectedValueOnce({ status: 503, message: 'temporarily unavailable' })
    await u.click(save())
    await waitFor(() => expect(error).toHaveBeenCalledWith('temporarily unavailable'))
    expect(mocks.getConfig).toHaveBeenCalledTimes(1)
    expect(save()).toBeEnabled()
    await u.click(save())
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(2))
    expect(mocks.updateConfig.mock.calls[1][0].version).toBe(2)
    expect(mocks.updateConfig.mock.calls[1][0].platforms.at(-1).platform).toBe('minimax')
  })

  it('preserves edits on conflict and blocks another save until explicit reload', async () => {
    const u = userEvent.setup(); await panel(); await add(u, 'kimi')
    mocks.updateConfig.mockRejectedValueOnce({ status: 409, message: 'version conflict' })
    await u.click(save())
    expect(await screen.findByRole('alert')).toHaveTextContent('Another administrator changed this configuration')
    expect(save()).toBeDisabled(); expect(mocks.getConfig).toHaveBeenCalledTimes(1)
    mocks.getConfig.mockResolvedValue({ ...config(), version: 9 })
    await u.click(screen.getByTestId('reload-conflict'))
    await waitFor(() => expect(screen.queryByTestId('reload-conflict')).not.toBeInTheDocument())
    await add(u, 'kimi'); await u.click(save())
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(2))
    expect(mocks.updateConfig.mock.calls[1][0].version).toBe(9)
  })

  it('keeps three secondary sections collapsed and preserves hidden groups while searching', async () => {
    const u = userEvent.setup()
    mocks.groups.mockResolvedValue([{ id: 42, name: 'Original', platform: 'openai' }, { id: 7, name: 'Needle', platform: 'gemini' }])
    await panel()
    const details = document.querySelectorAll('details')
    expect(details).toHaveLength(3)
    expect([...details].every(item => !item.open)).toBe(true)
    await u.type(screen.getByRole('searchbox', { name: 'Search group name, platform or ID' }), 'Needle')
    expect(screen.queryByText('Original')).not.toBeInTheDocument()
    await u.click(screen.getByRole('checkbox', { name: /Needle/ }))
    await u.click(save())
    await waitFor(() => expect(mocks.updateConfig).toHaveBeenCalledTimes(1))
    expect(mocks.updateConfig.mock.calls[0][0].group_ids).toEqual([7, 42])
    expect(mocks.updateConfig.mock.calls[0][0].ignored_error_categories).toEqual([])
  })

  it('starts empty, resets the draft, and hides Add when every platform is configured', async () => {
    const u = userEvent.setup(); const view = await panel({ ...config(), platforms: [] })
    await add(u, 'kimi')
    expect(screen.getByText('kimi')).toBeInTheDocument()
    await u.click(screen.getByTestId('reset-draft'))
    expect(screen.queryByText('kimi')).not.toBeInTheDocument()
    view.unmount()
    const { CONCRETE_PLATFORM_OPTIONS } = await import('@/constants/platforms')
    await panel({ ...config(), platforms: CONCRETE_PLATFORM_OPTIONS.map(({ value }) => ({ platform: value, enabled: true, models: [] })) })
    expect(screen.queryByTestId('open-add-platform')).not.toBeInTheDocument()
  })
})
