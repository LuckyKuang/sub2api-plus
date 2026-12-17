import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MonitorTemplateManagerDialog from '../MonitorTemplateManagerDialog'

const list = vi.hoisted(() => vi.fn())
const showError = vi.hoisted(() => vi.fn())
vi.mock('@/api/admin', () => ({ adminAPI: { channelMonitorTemplate: { list } } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: object) => unknown) => selector({ cachedPublicSettings: null, showError, showSuccess: vi.fn() }), { getState: () => ({ cachedPublicSettings: null, showError }) }) }))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const response = (name: string) => ({ items: [{ id: 1, name, provider: 'anthropic', body_override_mode: 'off' }] })
const dialog = (show: boolean) => <MonitorTemplateManagerDialog show={show} />

describe('monitor template list requests', () => {
  beforeEach(() => { list.mockReset(); showError.mockReset() })
  it.each(['resolve', 'reject'] as const)('ignores an obsolete dialog request that %ss', async outcome => {
    const old = deferred<ReturnType<typeof response>>()
    list.mockReturnValueOnce(old.promise).mockResolvedValueOnce(response('current-template'))
    const view = render(dialog(true))
    await act(async () => {})
    view.rerender(dialog(false))
    await act(async () => {})
    view.rerender(dialog(true))
    expect(await screen.findByText('current-template')).toBeVisible()
    await act(async () => { if (outcome === 'resolve') old.resolve(response('old-template')); else old.reject(new Error('obsolete')) })
    expect(screen.getByText('current-template')).toBeVisible()
    expect(screen.queryByText('old-template')).toBeNull()
    expect(showError).not.toHaveBeenCalled()
  })
  it('keeps reopened dialog loading until its own request settles', async () => {
    const old = deferred<ReturnType<typeof response>>()
    const current = deferred<ReturnType<typeof response>>()
    list.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    const view = render(dialog(true))
    await act(async () => {})
    view.rerender(dialog(false))
    await act(async () => {})
    view.rerender(dialog(true))
    await act(async () => old.resolve(response('old-template')))
    expect(screen.getByText('common.loading')).toBeVisible()
    expect(screen.queryByText('old-template')).toBeNull()
    await act(async () => current.resolve(response('current-template')))
    expect(screen.getByText('current-template')).toBeVisible()
  })
  it('does not report failures after closing', async () => {
    const pending = deferred<ReturnType<typeof response>>()
    list.mockReturnValueOnce(pending.promise)
    const view = render(dialog(true))
    view.rerender(dialog(false))
    await act(async () => {})
    await act(async () => pending.reject(new Error('closed')))
    expect(showError).not.toHaveBeenCalled()
  })
  it('loads provider tabs, filters templates and reports current request failure', async () => {
    const user = userEvent.setup()
    list.mockResolvedValueOnce({ items: [{ id: 1, name: 'claude-template', provider: 'anthropic', body_override_mode: 'merge' }, { id: 2, name: 'gpt-template', provider: 'openai', api_mode: 'responses', body_override_mode: 'off' }] })
    const view = render(dialog(true))
    expect(await screen.findByText('claude-template')).toBeVisible()
    expect(screen.queryByText('gpt-template')).toBeNull()
    await user.click(screen.getByRole('tab', { name: /openai/ }))
    expect(screen.getByText('gpt-template')).toBeVisible()
    expect(screen.queryByText('claude-template')).toBeNull()
    expect(screen.getByText('admin.channelMonitor.form.apiModeResponses')).toBeVisible()
    list.mockRejectedValueOnce(new Error('offline'))
    view.rerender(dialog(false))
    await act(async () => {})
    view.rerender(dialog(true))
    await waitFor(() => expect(showError).toHaveBeenCalledWith(expect.stringContaining('offline')))
  })
})
