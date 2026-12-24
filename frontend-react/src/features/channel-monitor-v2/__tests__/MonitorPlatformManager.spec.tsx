import { act } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MonitorPlatformManager from '../MonitorPlatformManager'
import type { MonitorModelCatalog, MonitorPlatformConfig } from '@/api/channelMonitorV2'
import { deferred, renderUser } from '@/features/user/__tests__/helpers'

const mocks = vi.hoisted(() => ({ catalog: vi.fn() }))
vi.mock('@/api/channelMonitorV2', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/channelMonitorV2')>(),
  getModelCatalog: mocks.catalog,
}))

const initial: MonitorPlatformConfig[] = [{
  platform: 'openai', enabled: true, models: ['gpt-configured'], model_display_mode: 'selected', excluded_models: ['gpt-excluded'],
}]
function catalog(models: string[]): MonitorModelCatalog {
  return { config_version: 1, range: '7d' as never, start: '', end: '', items: models.map(model => ({ platform: 'openai', model, success_requests: 1, error_requests: 0, sources: ['success'] })) }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.catalog.mockResolvedValue(catalog(['gpt-observed', 'gpt-configured']))
})

describe('MonitorPlatformManager catalog and change boundaries', () => {
  it('scopes the catalog to group IDs, deduplicates observed/configured models and emits a reversible batch exclusion', async () => {
    const u = userEvent.setup()
    const onUpdate = vi.fn()
    await renderUser(<MonitorPlatformManager modelValue={initial} groupIds={[2, 5]} onUpdateModelValue={onUpdate} />)
    expect(mocks.catalog).toHaveBeenCalledWith('openai', [2, 5], expect.any(AbortSignal))
    expect(screen.getAllByRole('checkbox', { name: 'Select gpt-configured' })).toHaveLength(1)
    expect(screen.queryByRole('checkbox', { name: 'Select gpt-excluded' })).not.toBeInTheDocument()
    fireEvent.click(document.querySelector('[data-category="other"]') as HTMLElement)
    await u.click(screen.getByRole('checkbox', { name: 'Select gpt-observed' }))
    await u.click(screen.getByRole('button', { name: 'Exclude' }))
    expect(onUpdate).toHaveBeenCalledTimes(1)
    expect(onUpdate).toHaveBeenCalledWith([expect.objectContaining({ models: ['gpt-configured'], excluded_models: ['gpt-excluded', 'gpt-observed'] })])
    expect(screen.getByRole('status')).toHaveTextContent('pending save')
    await u.click(screen.getByTestId('undo-model-change'))
    expect(onUpdate).toHaveBeenLastCalledWith(initial)
  })

  it('aborts and ignores a stale group-scoped catalog after a newer response completes', async () => {
    const first = deferred<MonitorModelCatalog>()
    const second = deferred<MonitorModelCatalog>()
    mocks.catalog.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const view = await renderUser(<MonitorPlatformManager modelValue={initial} groupIds={[2]} />)
    await waitFor(() => expect(mocks.catalog).toHaveBeenCalledTimes(1))
    const firstSignal = mocks.catalog.mock.calls[0][2] as AbortSignal
    view.rerender(<MonitorPlatformManager modelValue={initial} groupIds={[5]} />)
    await waitFor(() => expect(mocks.catalog).toHaveBeenCalledTimes(2))
    expect(firstSignal.aborted).toBe(true)
    expect(mocks.catalog).toHaveBeenLastCalledWith('openai', [5], expect.any(AbortSignal))
    await act(async () => second.resolve(catalog(['gpt-new'])))
    fireEvent.click(document.querySelector('[data-category="other"]') as HTMLElement)
    expect(await screen.findByRole('checkbox', { name: 'Select gpt-new' })).toBeInTheDocument()
    await act(async () => first.resolve(catalog(['gpt-stale'])))
    expect(screen.queryByRole('checkbox', { name: 'Select gpt-stale' })).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Select gpt-new' })).toBeInTheDocument()
  })

  it('reports catalog failure and retries without losing configured models or applying a mutation', async () => {
    const u = userEvent.setup()
    mocks.catalog.mockRejectedValueOnce(new Error('catalog too large')).mockResolvedValueOnce(catalog(['gpt-observed']))
    const onUpdate = vi.fn()
    await renderUser(<MonitorPlatformManager modelValue={initial} groupIds={[2]} onUpdateModelValue={onUpdate} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('catalog too large')
    expect(screen.getByRole('checkbox', { name: 'Select gpt-configured' })).toBeInTheDocument()
    expect(onUpdate).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: 'Retry' }))
    fireEvent.click(document.querySelector('[data-category="other"]') as HTMLElement)
    expect(await screen.findByRole('checkbox', { name: 'Select gpt-observed' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(mocks.catalog).toHaveBeenCalledTimes(2)
  })

  it('prevents all model/platform writes while disabled and aborts catalog work on unmount', async () => {
    const pending = deferred<MonitorModelCatalog>()
    mocks.catalog.mockReturnValue(pending.promise)
    const onUpdate = vi.fn()
    const view = await renderUser(<MonitorPlatformManager modelValue={initial} groupIds={[2]} disabled onUpdateModelValue={onUpdate} />)
    await waitFor(() => expect(mocks.catalog).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('checkbox', { name: 'Select gpt-configured' })).toBeDisabled()
    expect(screen.getByTestId('remove-platform')).toBeDisabled()
    expect(screen.getByTestId('open-model-picker')).toBeDisabled()
    expect(screen.getByTestId('open-add-platform')).toBeDisabled()
    expect(screen.getByTestId('select-visible-models')).toBeDisabled()
    expect(onUpdate).not.toHaveBeenCalled()
    const signal = mocks.catalog.mock.calls[0][2] as AbortSignal
    view.unmount()
    await waitFor(() => expect(signal.aborted).toBe(true))
    await act(async () => pending.resolve(catalog(['gpt-late'])))
  })

  it('adds a normalized platform and keeps the available-platform list deduplicated', async () => {
    const u = userEvent.setup()
    const onUpdate = vi.fn()
    await renderUser(<MonitorPlatformManager modelValue={[initial[0], { platform: 'gemini', enabled: false, models: [], model_display_mode: 'all' }]} groupIds={[]} onUpdateModelValue={onUpdate} />)
    await screen.findByRole('checkbox', { name: 'Select gpt-configured' })
    await u.click(screen.getByTestId('remove-platform'))
    expect(onUpdate).toHaveBeenLastCalledWith([expect.objectContaining({ platform: 'gemini' })])
    await u.click(screen.getByTestId('open-add-platform'))
    expect(screen.getByTestId('add-platform')).toBeDisabled()
    await u.click(screen.getByRole('combobox', { name: 'Select a platform' }))
    await u.click(await screen.findByRole('option', { name: 'Anthropic' }))
    await u.click(screen.getByTestId('add-platform'))
    expect(onUpdate).toHaveBeenLastCalledWith([
      expect.objectContaining({ platform: 'openai' }),
      expect.objectContaining({ platform: 'gemini' }),
      expect.objectContaining({ platform: 'anthropic', enabled: true, models: [], model_display_mode: 'all', excluded_models: [] }),
    ])
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search platforms' }), { target: { value: 'no-such-platform' } })
    expect(screen.getAllByText('No matching platforms. Add a platform to begin.')).toHaveLength(2)
    expect(onUpdate).toHaveBeenCalledTimes(2)
  })

  it('searches and selects current results without excluding nonmatching models', async () => {
    const u = userEvent.setup()
    const onUpdate = vi.fn()
    const platforms: MonitorPlatformConfig[] = [{ platform: 'openai', enabled: true, models: ['Alpha', 'Bravo', 'charlie'], model_display_mode: 'selected', excluded_models: ['Hidden'] }]
    mocks.catalog.mockResolvedValue(catalog(['Alpha', 'Bravo', 'charlie']))
    await renderUser(<MonitorPlatformManager modelValue={platforms} groupIds={[]} onUpdateModelValue={onUpdate} />)
    await screen.findByRole('checkbox', { name: 'Select Alpha' })
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search model names…' }), { target: { value: 'brav' } })
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Select Alpha' })).not.toBeInTheDocument())
    expect(screen.getByRole('checkbox', { name: 'Select Bravo' })).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('select-visible-models'))
    await u.click(screen.getByRole('button', { name: 'Exclude' }))
    expect(onUpdate).toHaveBeenCalledWith([expect.objectContaining({ models: ['Alpha', 'charlie'], excluded_models: ['Bravo', 'Hidden'] })])
  })

  it('allows pausing and removing unknown saved platforms and undo restores their exact rules', async () => {
    const first = { platform: 'custom', enabled: true, models: ['Alpha'], model_display_mode: 'selected' as const, excluded_models: ['hidden'] }
    const second = { platform: 'other-provider', enabled: false, models: [], model_display_mode: 'all' as const, excluded_models: [] }
    mocks.catalog.mockResolvedValue({
      config_version: 7, range: '30d' as never, start: '', end: '',
      items: [{ platform: 'custom', model: 'Alpha', sources: ['success'] as never, success_requests: 2, error_requests: 0 }],
    })
    const onUpdate = vi.fn()
    function Harness() {
      const [value, setValue] = useState<MonitorPlatformConfig[]>([first, second])
      return <MonitorPlatformManager modelValue={value} groupIds={[]} onUpdateModelValue={next => { onUpdate(next); setValue(next) }} />
    }
    await renderUser(<Harness />)
    await screen.findByRole('checkbox', { name: 'Select Alpha' })
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(onUpdate).toHaveBeenLastCalledWith([{ ...first, enabled: false }, second]))
    fireEvent.click(screen.getByTestId('remove-platform'))
    await waitFor(() => expect(onUpdate).toHaveBeenLastCalledWith([second]))
    fireEvent.click(screen.getByTestId('undo-model-change'))
    await waitFor(() => expect(onUpdate).toHaveBeenLastCalledWith([{ ...first, enabled: false }, second]))
  })

  it('tags zero-traffic seeds truthfully and ignores stale catalog responses after switching platforms', async () => {
    const first = deferred<MonitorModelCatalog>()
    const initialPlatforms: MonitorPlatformConfig[] = [
      { platform: 'custom', enabled: true, models: ['Alpha'], model_display_mode: 'selected', excluded_models: [] },
      { platform: 'other-provider', enabled: false, models: [], model_display_mode: 'all', excluded_models: [] },
    ]
    mocks.catalog.mockReturnValueOnce(first.promise).mockResolvedValueOnce({
      config_version: 7, range: '30d' as never, start: '', end: '',
      items: [
        { platform: 'other-provider', model: 'real-traffic', sources: ['error'] as never, success_requests: 0, error_requests: 1 },
        { platform: 'other-provider', model: 'configured-only', sources: ['configured'] as never, success_requests: 0, error_requests: 0 },
      ],
    })
    function Harness() {
      const [value, setValue] = useState<MonitorPlatformConfig[]>(initialPlatforms)
      return <MonitorPlatformManager modelValue={value} groupIds={[]} onUpdateModelValue={setValue} />
    }
    await renderUser(<Harness />)
    await waitFor(() => expect(mocks.catalog).toHaveBeenCalledTimes(1))
    fireEvent.click(document.querySelector('[data-platform="other-provider"]') as HTMLElement)
    await waitFor(() => expect(mocks.catalog).toHaveBeenCalledTimes(2))
    await act(async () => first.resolve({
      config_version: 7, range: '30d' as never, start: '', end: '',
      items: [{ platform: 'other-provider', model: 'wrong-platform', sources: ['success'] as never, success_requests: 1, error_requests: 0 }],
    }))
    fireEvent.click(document.querySelector('[data-category="named"]') as HTMLElement)
    expect(await screen.findByRole('checkbox', { name: 'Select real-traffic' })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Select wrong-platform' })).not.toBeInTheDocument()
    fireEvent.click(document.querySelector('[data-mode="selected"]') as HTMLElement)
    await waitFor(() => expect(screen.getByTestId('open-model-picker')).toBeEnabled())
    fireEvent.click(screen.getByTestId('open-model-picker'))
    const picker = await screen.findByRole('dialog')
    expect(within(picker).getByText('real-traffic')).toBeInTheDocument()
    expect(within(picker).getByText('Observed traffic')).toBeInTheDocument()
    expect(within(picker).getByText('configured-only')).toBeInTheDocument()
    expect(within(picker).getByText('Configured')).toBeInTheDocument()
  })
})
