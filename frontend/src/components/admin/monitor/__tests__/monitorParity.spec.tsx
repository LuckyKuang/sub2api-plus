import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MonitorActionsCell from '../MonitorActionsCell'
import MonitorTemplateApplyPickerDialog from '../MonitorTemplateApplyPickerDialog'

const api = vi.hoisted(() => ({ associated: vi.fn(), apply: vi.fn(), showError: vi.fn(), showSuccess: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI: { channelMonitorTemplate: { listAssociatedMonitors: api.associated, apply: api.apply } } }))
vi.mock('@/lib/compatServices', () => ({ useAppStore: () => ({ showError: api.showError, showSuccess: api.showSuccess }) }))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return {
    ...actual,
    useI18n: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key, te: () => false, locale: { value: 'en' } }),
  }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
const monitors = [
  { id: 1, name: 'Primary', provider: 'openai', api_mode: 'chat', enabled: true },
  { id: 2, name: 'Disabled backup', provider: 'anthropic', enabled: false },
]

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  api.associated.mockResolvedValue({ items: monitors })
})

describe('MonitorActionsCell parity', () => {
  it('allows a manual check when automatic scheduling is disabled', async () => {
    const row = { id: 42, name: 'primary', provider: 'openai', enabled: false } as never
    const onRun = vi.fn()
    render(<MonitorActionsCell row={row} running={false} probesEnabled duplicating={false} onRun={onRun} />)
    const run = screen.getByTestId('monitor-run')
    expect(run).toBeEnabled()
    await click(run)
    expect(onRun).toHaveBeenCalledWith(row)
  })

  it('allows a manual check when no daily window is configured', async () => {
    const row = { id: 42, name: 'primary', provider: 'openai', enabled: true } as never
    const onRun = vi.fn()
    render(<MonitorActionsCell row={row} running={false} probesEnabled duplicating={false} onRun={onRun} />)
    const run = screen.getByTestId('monitor-run')
    expect(run).toBeEnabled()
    await click(run)
    expect(onRun).toHaveBeenCalledWith(row)
  })
})

describe('MonitorTemplateApplyPickerDialog parity', () => {
  it.each(['resolve', 'reject'] as const)('ignores an old associated-monitor request that %ss after switching templates', async outcome => {
    const old = deferred<{ items: typeof monitors }>()
    api.associated.mockReturnValueOnce(old.promise).mockResolvedValueOnce({
      items: [{ id: 3, name: 'Current monitor', provider: 'openai', api_mode: 'responses', enabled: true }],
    })
    const view = render(<MonitorTemplateApplyPickerDialog show templateId={7} templateName="Template" />)
    await act(async () => {})
    view.rerender(<MonitorTemplateApplyPickerDialog show templateId={8} templateName="Current" />)
    await act(async () => {})
    expect(await screen.findByText('Current monitor')).toBeInTheDocument()
    if (outcome === 'resolve') await act(async () => { old.resolve({ items: monitors }) })
    else await act(async () => { old.reject(new Error('old list failed')) })
    await act(async () => {})
    expect(document.body.textContent).toContain('Current monitor')
    expect(document.body.textContent).not.toContain('Primary')
    expect(api.showError).not.toHaveBeenCalled()
  })

  it('does not emit success or close a reopened dialog when an older apply resolves', async () => {
    const old = deferred<{ affected: number }>()
    api.apply.mockReturnValueOnce(old.promise)
    const onApplied = vi.fn()
    const onClose = vi.fn()
    const view = render(<MonitorTemplateApplyPickerDialog show templateId={7} templateName="Template" onApplied={onApplied} onClose={onClose} />)
    await waitFor(() => expect(screen.getByText('Primary')).toBeInTheDocument())
    await click(screen.getByRole('button', { name: /applyPickerConfirm/ }))
    await waitFor(() => expect(api.apply).toHaveBeenCalledTimes(1))
    view.rerender(<MonitorTemplateApplyPickerDialog show={false} templateId={7} templateName="Template" onApplied={onApplied} onClose={onClose} />)
    await act(async () => {})
    view.rerender(<MonitorTemplateApplyPickerDialog show templateId={7} templateName="Template" onApplied={onApplied} onClose={onClose} />)
    await act(async () => {})
    await waitFor(() => expect(screen.getByText('Primary')).toBeInTheDocument())
    await act(async () => { old.resolve({ affected: 2 }) })
    await act(async () => {})
    expect(onApplied).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(api.showSuccess).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /applyPickerConfirm/ })).toBeEnabled()
  })
})
