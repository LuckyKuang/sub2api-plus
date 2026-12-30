import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ScheduledTestsPanel from '../ScheduledTestsPanel'

const api = vi.hoisted(() => ({ listByAccount: vi.fn(), listResults: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() }))
const notices = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI: { scheduledTests: api } }))
vi.mock('@/stores/app', () => {
  const state = { showError: notices.showError, showSuccess: notices.showSuccess }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const plan = (id: number, extra: Record<string, unknown> = {}) => ({
  id, account_id: 7, model_id: `model-${id}`, cron_expression: '0 * * * *', max_results: 100,
  enabled: true, auto_recover: false, ...extra,
})
const result = (id: number, extra: Record<string, unknown> = {}) => ({
  id, status: 'success', latency_ms: 42, started_at: '2026-10-03T00:00:00Z', response_text: `response-${id}`, ...extra,
})
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
const panel = (show = true, accountId: number | null = 7) => <ScheduledTestsPanel show={show} accountId={accountId} modelOptions={[{ value: 'model-1', label: 'Model one' }, { value: 'model-2', label: 'Model two' }]} />
async function openPanel() {
  const view = render(panel(false))
  view.rerender(panel())
  await screen.findByText('model-1')
  return view
}
function header(id: number) { return screen.getByText(`model-${id}`).closest<HTMLElement>('.cursor-pointer')! }
async function chooseModel(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(screen.getByRole('combobox'))
  await user.click(screen.getByRole('option', { name: label }))
}

beforeEach(() => {
  vi.clearAllMocks()
  api.listByAccount.mockResolvedValue([plan(1)])
  api.listResults.mockResolvedValue([])
  api.create.mockResolvedValue(plan(2))
  api.update.mockImplementation(async (id: number, patch: object) => ({ ...plan(id), ...patch }))
  api.delete.mockResolvedValue(undefined)
})

describe('ScheduledTestsPanel requirement: only the current account and plan may populate the dialog', () => {
  it.each(['resolve', 'reject'] as const)('ignores an old account plan request that later %ss', async outcome => {
    const old = deferred<ReturnType<typeof plan>[]>()
    api.listByAccount.mockReturnValueOnce(old.promise).mockResolvedValueOnce([plan(2)])
    const view = render(panel(false))
    view.rerender(panel())
    await waitFor(() => expect(api.listByAccount).toHaveBeenCalledWith(7))
    view.rerender(panel(true, 8))
    await screen.findByText('model-2')
    if (outcome === 'resolve') old.resolve([plan(1)])
    else old.reject(new Error('obsolete failure'))
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByText('model-1')).not.toBeInTheDocument()
    expect(screen.getByText('model-2')).toBeInTheDocument()
    expect(notices.showError).not.toHaveBeenCalled()
  })

  it('shows a current load failure without inventing plans', async () => {
    api.listByAccount.mockRejectedValueOnce(new Error('plans unavailable'))
    render(panel(false)).rerender(panel())
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('plans unavailable'))
    expect(screen.getByText('admin.scheduledTests.noPlans')).toBeInTheDocument()
  })

  it.each(['resolve', 'reject'] as const)('ignores an old result request that later %ss', async outcome => {
    const old = deferred<ReturnType<typeof result>[]>()
    api.listByAccount.mockReset().mockResolvedValue([plan(1), plan(2)])
    api.listResults.mockReturnValueOnce(old.promise).mockResolvedValueOnce([result(22)])
    await openPanel()
    await fireEvent.click(header(1))
    await fireEvent.click(header(2))
    await waitFor(() => expect(api.listResults).toHaveBeenCalledWith(2, 20))
    await userEvent.click(await screen.findByText('admin.scheduledTests.responseText'))
    expect(await screen.findByText('response-22')).toBeInTheDocument()
    if (outcome === 'resolve') old.resolve([result(11)])
    else old.reject(new Error('obsolete results failure'))
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByText('response-11')).not.toBeInTheDocument()
    expect(screen.getByText('response-22')).toBeInTheDocument()
    expect(notices.showError).not.toHaveBeenCalled()
  })

  it('invalidates results when the same plan is collapsed and reopened', async () => {
    const old = deferred<ReturnType<typeof result>[]>()
    api.listResults.mockReturnValueOnce(old.promise).mockResolvedValueOnce([result(22)])
    await openPanel()
    await fireEvent.click(header(1))
    await fireEvent.click(header(1))
    await fireEvent.click(header(1))
    expect(await screen.findByText('admin.scheduledTests.responseText')).toBeInTheDocument()
    await userEvent.click(screen.getByText('admin.scheduledTests.responseText'))
    expect(await screen.findByText('response-22')).toBeInTheDocument()
    await act(async () => { old.resolve([result(11)]); await Promise.resolve() })
    expect(screen.queryByText('response-11')).not.toBeInTheDocument()
    expect(screen.getByText('response-22')).toBeInTheDocument()
  })
})

describe('ScheduledTestsPanel requirement: explicit writes preserve usable state on failure', () => {
  it('requires a model and cron before creating, then persists explicit settings and resets the form', async () => {
    const user = userEvent.setup()
    await openPanel()
    await user.click(screen.getByRole('button', { name: 'admin.scheduledTests.addPlan' }))
    const save = screen.getByRole('button', { name: 'common.save' })
    expect(save).toBeDisabled()
    fireEvent.click(save)
    expect(api.create).not.toHaveBeenCalled()
    await chooseModel(user, 'Model one')
    await user.type(screen.getByPlaceholderText('*/30 * * * *'), '15 * * * *')
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '' } })
    const form = screen.getByPlaceholderText('*/30 * * * *').closest('.grid')!.parentElement!
    await user.click(within(form).getAllByRole('switch')[0])
    await user.click(within(form).getAllByRole('switch')[1])
    await user.click(save)
    await waitFor(() => expect(api.create).toHaveBeenCalledExactlyOnceWith({ account_id: 7, model_id: 'model-1', cron_expression: '15 * * * *', enabled: false, max_results: 100, auto_recover: true }))
    await waitFor(() => expect(screen.queryByPlaceholderText('*/30 * * * *')).not.toBeInTheDocument())
  })

  it('keeps creation input after a failed write and sends only one request on repeated clicks', async () => {
    const pending = deferred<ReturnType<typeof plan>>()
    api.create.mockReturnValueOnce(pending.promise)
    const user = userEvent.setup()
    await openPanel()
    await user.click(screen.getByRole('button', { name: 'admin.scheduledTests.addPlan' }))
    await chooseModel(user, 'Model one')
    await user.type(screen.getByPlaceholderText('*/30 * * * *'), '0 * * * *')
    const save = screen.getByRole('button', { name: 'common.save' })
    await user.click(save)
    expect(save).toBeDisabled()
    fireEvent.click(save)
    expect(api.create).toHaveBeenCalledTimes(1)
    await act(async () => { pending.reject(new Error('create rejected')); await Promise.resolve() })
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('create rejected'))
    expect(screen.getByPlaceholderText('*/30 * * * *')).toHaveValue('0 * * * *')
    expect(notices.showSuccess).not.toHaveBeenCalled()
  })

  it.each([
    ['success', {}],
    ['failure', new Error('toggle rejected')],
  ] as const)('handles an enabled-state %s without replacing other plan fields', async (_label, outcome) => {
    if (outcome instanceof Error) api.update.mockRejectedValueOnce(outcome)
    const user = userEvent.setup()
    await openPanel()
    await user.click(within(header(1)).getByRole('switch'))
    await waitFor(() => expect(api.update).toHaveBeenCalledExactlyOnceWith(1, { enabled: false }))
    if (outcome instanceof Error) {
      await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('toggle rejected'))
      expect(within(header(1)).getByRole('switch')).toHaveAttribute('aria-checked', 'true')
    } else {
      await waitFor(() => expect(within(header(1)).getByRole('switch')).toHaveAttribute('aria-checked', 'false'))
      expect(notices.showSuccess).toHaveBeenCalledWith('admin.scheduledTests.updateSuccess')
    }
    expect(header(1)).toHaveTextContent('0 * * * *')
  })

  it('cancels editing without writing and saves edited settings exactly once', async () => {
    const user = userEvent.setup()
    await openPanel()
    await user.click(screen.getByTitle('admin.scheduledTests.editPlan'))
    fireEvent.change(screen.getByPlaceholderText('*/30 * * * *'), { target: { value: '45 * * * *' } })
    await user.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(api.update).not.toHaveBeenCalled()
    expect(header(1)).toHaveTextContent('0 * * * *')
    await user.click(screen.getByTitle('admin.scheduledTests.editPlan'))
    fireEvent.change(screen.getByPlaceholderText('*/30 * * * *'), { target: { value: '45 * * * *' } })
    await user.click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.update).toHaveBeenCalledExactlyOnceWith(1, { model_id: 'model-1', cron_expression: '45 * * * *', max_results: 100, enabled: true, auto_recover: false }))
    await waitFor(() => expect(header(1)).toHaveTextContent('45 * * * *'))
  })

  it('cancels deletion without writing, and a failed delete keeps the plan and confirmation usable', async () => {
    api.delete.mockRejectedValueOnce(new Error('delete rejected'))
    const user = userEvent.setup()
    await openPanel()
    await user.click(screen.getByTitle('admin.scheduledTests.deletePlan'))
    await user.click(within(screen.getByRole('dialog', { name: 'admin.scheduledTests.deletePlan' })).getByRole('button', { name: 'common.cancel' }))
    expect(api.delete).not.toHaveBeenCalled()
    await user.click(screen.getByTitle('admin.scheduledTests.deletePlan'))
    await user.click(within(screen.getByRole('dialog', { name: 'admin.scheduledTests.deletePlan' })).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('delete rejected'))
    expect(screen.getByText('model-1')).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'admin.scheduledTests.deletePlan' })).not.toBeInTheDocument()
  })

  it('removes a deleted expanded plan and clears its results', async () => {
    api.listResults.mockResolvedValue([result(11)])
    const user = userEvent.setup()
    await openPanel()
    await fireEvent.click(header(1))
    await userEvent.click(await screen.findByText('admin.scheduledTests.responseText'))
    expect(await screen.findByText('response-11')).toBeInTheDocument()
    await user.click(screen.getByTitle('admin.scheduledTests.deletePlan'))
    await user.click(within(screen.getByRole('dialog', { name: 'admin.scheduledTests.deletePlan' })).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(screen.queryByText('model-1')).not.toBeInTheDocument())
    expect(screen.getByText('admin.scheduledTests.noPlans')).toBeInTheDocument()
    expect(screen.queryByText('response-11')).not.toBeInTheDocument()
    expect(api.delete).toHaveBeenCalledExactlyOnceWith(1)
  })

  it('renders success, running and failed results and toggles their details without another request', async () => {
    api.listResults.mockResolvedValue([
      result(1),
      result(2, { status: 'running', response_text: '' }),
      result(3, { status: 'failed', latency_ms: 0, response_text: '', error_message: 'upstream failed' }),
    ])
    await openPanel()
    await fireEvent.click(header(1))
    expect(await screen.findByText('admin.scheduledTests.success')).toBeInTheDocument()
    expect(screen.getByText('admin.scheduledTests.running')).toBeInTheDocument()
    expect(screen.getByText('admin.scheduledTests.failed')).toBeInTheDocument()
    expect(screen.queryByText('upstream failed')).not.toBeInTheDocument()
    await userEvent.click(screen.getByText('admin.scheduledTests.errorMessage'))
    expect(screen.getByText('upstream failed')).toBeInTheDocument()
    await userEvent.click(screen.getByText('admin.scheduledTests.errorMessage'))
    expect(screen.queryByText('upstream failed')).not.toBeInTheDocument()
    await userEvent.click(screen.getByText('admin.scheduledTests.responseText'))
    expect(screen.getByText('response-1')).toBeInTheDocument()
    expect(api.listResults).toHaveBeenCalledExactlyOnceWith(1, 20)
  })
})
