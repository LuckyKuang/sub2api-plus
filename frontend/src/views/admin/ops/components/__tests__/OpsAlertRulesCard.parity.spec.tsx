import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import OpsAlertRulesCard from '../OpsAlertRulesCard'

let desktop = true
const api = vi.hoisted(() => ({
  listAlertRules: vi.fn(),
  createAlertRule: vi.fn(),
  updateAlertRule: vi.fn(),
  deleteAlertRule: vi.fn(),
  getAll: vi.fn(),
}))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))
vi.mock('@/api/admin/ops', () => ({ opsAPI: api }))
vi.mock('@/api', () => ({ adminAPI: { groups: { getAll: api.getAll } } }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => desktop }))
vi.mock('@/stores/app', () => {
  const state = { showError: notices.showError, showSuccess: notices.showSuccess }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))

function rule(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    name: 'Error rate',
    description: 'desc',
    enabled: true,
    metric_type: 'error_rate',
    operator: '>',
    threshold: 1,
    window_minutes: 1,
    sustained_minutes: 2,
    severity: 'P1',
    cooldown_minutes: 10,
    notify_email: true,
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const choose = async (trigger: Element, name: string | RegExp) => {
  await click(trigger)
  await click(await screen.findByRole('option', { name }))
}

beforeEach(() => {
  vi.clearAllMocks()
  desktop = true
  api.listAlertRules.mockResolvedValue([rule()])
  api.createAlertRule.mockResolvedValue(rule())
  api.updateAlertRule.mockResolvedValue(rule())
  api.deleteAlertRule.mockResolvedValue(undefined)
  api.getAll.mockResolvedValue([{ id: 3, name: 'Group Three' }])
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

  it('OpsAlertRulesCard crud and validation > loads rules and groups, sorts newest first and renders desktop rows', async () => {
    api.listAlertRules.mockResolvedValue([
      rule({ id: 1, name: 'Older', description: '', updated_at: '' }),
      rule({ id: 2, name: 'Newer', enabled: false }),
    ])
    const view = render(<OpsAlertRulesCard />)
    await screen.findByText('Newer')
    expect(api.listAlertRules).toHaveBeenCalledTimes(1)
    expect(api.getAll).toHaveBeenCalledTimes(1)
    const rows = Array.from(view.container.querySelectorAll('tbody tr'))
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('Newer')
    expect(rows[0]).toHaveTextContent('common.disabled')
    expect(rows[1]).toHaveTextContent('Older')
    expect(rows[1]).toHaveTextContent('common.enabled')
  })

  it('OpsAlertRulesCard crud and validation > surfaces load and group failures without crashing', async () => {
    api.listAlertRules.mockRejectedValue({ response: { data: { detail: 'rules failed' } } })
    api.getAll.mockRejectedValue(new Error('groups failed'))
    render(<OpsAlertRulesCard />)
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('rules failed'))
    expect(await screen.findByText('admin.ops.alertRules.empty')).toBeInTheDocument()
    api.listAlertRules.mockRejectedValueOnce(new Error('network'))
    await click(screen.getByRole('button', { name: /common\.refresh/ }))
    await waitFor(() => expect(notices.showError).toHaveBeenLastCalledWith('admin.ops.alertRules.loadFailed'))
  })

  it('OpsAlertRulesCard crud and validation > validates required fields before saving', async () => {
    api.listAlertRules.mockResolvedValue([rule({ operator: '', threshold: null, window_minutes: 2 })])
    render(<OpsAlertRulesCard />)
    await screen.findByText('Error rate')
    await click(screen.getByRole('button', { name: 'admin.ops.alertRules.create' }))
    let dialog = screen.getByRole('dialog')
    const nameInput = within(dialog).getAllByRole('textbox')[0]!
    await change(nameInput, '')
    await click(within(dialog).getByRole('button', { name: 'common.save' }))
    expect(api.createAlertRule).not.toHaveBeenCalled()
    expect(notices.showError).toHaveBeenCalledWith('admin.ops.alertRules.validation.nameRequired')

    await change(nameInput, 'Rule')
    const combos = within(dialog).getAllByRole('combobox')
    await choose(combos[0]!, 'admin.ops.alertRules.metrics.groupAvailableAccounts')
    expect(within(dialog).getByText('admin.ops.alertRules.hints.groupRequired')).toBeInTheDocument()
    await click(within(dialog).getByRole('button', { name: 'common.save' }))
    expect(notices.showError).toHaveBeenLastCalledWith('admin.ops.alertRules.validation.groupIdRequired')
    expect(api.createAlertRule).not.toHaveBeenCalled()

    await click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await click(screen.getByRole('button', { name: 'common.edit' }))
    dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('admin.ops.alertRules.validation.operatorRequired')).toBeInTheDocument()
    expect(within(dialog).getByText('admin.ops.alertRules.validation.thresholdRequired')).toBeInTheDocument()
    expect(within(dialog).getByText('admin.ops.alertRules.validation.windowRange')).toBeInTheDocument()
    notices.showError.mockClear()
    await click(within(dialog).getByRole('button', { name: 'common.save' }))
    expect(notices.showError).toHaveBeenCalledWith('admin.ops.alertRules.validation.operatorRequired')
    expect(api.updateAlertRule).not.toHaveBeenCalled()
  })

  it('OpsAlertRulesCard crud and validation > rejects a saved rule with an empty metric_type', async () => {
    api.listAlertRules.mockResolvedValue([rule({ metric_type: '' })])
    render(<OpsAlertRulesCard />)
    await screen.findByText('Error rate')
    await click(screen.getByRole('button', { name: 'common.edit' }))
    const dialog = screen.getByRole('dialog')
    await click(within(dialog).getByRole('button', { name: 'common.save' }))
    expect(notices.showError).toHaveBeenCalledWith('admin.ops.alertRules.validation.metricRequired')
    expect(api.updateAlertRule).not.toHaveBeenCalled()
  })

  it('OpsAlertRulesCard crud and validation > creates, edits and saves rules including failure paths', async () => {
    render(<OpsAlertRulesCard />)
    await screen.findByText('Error rate')
    await click(screen.getByRole('button', { name: 'admin.ops.alertRules.create' }))
    let dialog = screen.getByRole('dialog')
    await change(within(dialog).getAllByRole('textbox')[0]!, 'New rule')
    await choose(within(dialog).getAllByRole('combobox')[0]!, 'admin.ops.alertRules.metrics.cpu')
    const combos = within(dialog).getAllByRole('combobox')
    await choose(combos[2]!, 'admin.ops.alertRules.form.allGroups')
    await click(within(dialog).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.createAlertRule).toHaveBeenCalledWith(expect.objectContaining({
      name: 'New rule',
      metric_type: 'cpu_usage_percent',
    })))
    expect(api.createAlertRule.mock.calls[0]![0]).not.toHaveProperty('filters')
    await waitFor(() => expect(notices.showSuccess).toHaveBeenCalledWith('admin.ops.alertRules.saveSuccess'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.edit' })).toBeInTheDocument())

    api.createAlertRule.mockRejectedValueOnce({ response: { data: { detail: 'save failed' } } })
    await click(screen.getByRole('button', { name: 'admin.ops.alertRules.create' }))
    dialog = screen.getByRole('dialog')
    await change(within(dialog).getAllByRole('textbox')[0]!, 'Fail rule')
    await click(within(dialog).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('save failed'))

    api.createAlertRule.mockRejectedValueOnce(new Error('boom'))
    await click(within(dialog).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('admin.ops.alertRules.saveFailed'))

    await click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await click(screen.getByRole('button', { name: 'common.edit' }))
    dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('admin.ops.alertRules.editTitle')).toBeInTheDocument()
    await click(within(dialog).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.updateAlertRule).toHaveBeenCalledWith(1, expect.objectContaining({ name: 'Error rate' })))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.edit' })).toBeInTheDocument())

    api.updateAlertRule.mockRejectedValueOnce(new Error('update failed'))
    await click(screen.getByRole('button', { name: 'common.edit' }))
    dialog = screen.getByRole('dialog')
    await click(within(dialog).getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('admin.ops.alertRules.saveFailed'))
  })

  it('OpsAlertRulesCard crud and validation > handles delete confirmation, cancel and failure paths', async () => {
    render(<OpsAlertRulesCard />)
    await screen.findByText('Error rate')
    await click(screen.getByRole('button', { name: 'common.delete' }))
    let confirm = screen.getByRole('dialog')
    expect(within(confirm).getByText('admin.ops.alertRules.deleteConfirmMessage')).toBeInTheDocument()
    await click(within(confirm).getByRole('button', { name: 'common.cancel' }))
    expect(screen.queryByText('admin.ops.alertRules.deleteConfirmMessage')).not.toBeInTheDocument()

    await click(screen.getByRole('button', { name: 'common.delete' }))
    confirm = screen.getByRole('dialog')
    await click(within(confirm).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(api.deleteAlertRule).toHaveBeenCalledWith(1))
    await waitFor(() => expect(notices.showSuccess).toHaveBeenCalledWith('admin.ops.alertRules.deleteSuccess'))
    await waitFor(() => expect(screen.queryByText('admin.ops.alertRules.deleteConfirmMessage')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.delete' })).toBeInTheDocument())

    api.deleteAlertRule.mockRejectedValueOnce({ response: { data: { detail: 'delete failed' } } })
    await click(screen.getByRole('button', { name: 'common.delete' }))
    confirm = screen.getByRole('dialog')
    await click(within(confirm).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('delete failed'))

    api.deleteAlertRule.mockRejectedValueOnce(new Error('offline'))
    confirm = screen.getByRole('dialog')
    await click(within(confirm).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('admin.ops.alertRules.deleteFailed'))
    expect(api.deleteAlertRule).toHaveBeenCalledTimes(3)
  })

  it('OpsAlertRulesCard crud and validation > renders mobile cards and wires edit/delete actions', async () => {
    desktop = false
    render(<OpsAlertRulesCard />)
    await screen.findByText('Error rate')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(document.body.textContent).toContain('desc')
    await click(screen.getByRole('button', { name: 'common.edit' }))
    expect(screen.getByText('admin.ops.alertRules.editTitle')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'common.cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await click(screen.getByRole('button', { name: 'common.delete' }))
    expect(screen.getByText('admin.ops.alertRules.deleteConfirmMessage')).toBeInTheDocument()
  })

  it('OpsAlertRulesCard crud and validation > handles empty group options and group metric selection state', async () => {
    desktop = false
    api.getAll.mockRejectedValue(new Error('no groups'))
    api.listAlertRules.mockResolvedValue([rule({ filters: { group_id: '3' } })])
    render(<OpsAlertRulesCard />)
    await screen.findByText('Error rate')
    await click(screen.getByRole('button', { name: 'common.edit' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('admin.ops.alertRules.editTitle')).toBeInTheDocument()
    const metricCombo = within(dialog).getAllByRole('combobox')[0]!
    await choose(metricCombo, 'admin.ops.alertRules.metrics.groupAvailableAccounts')
    expect(within(dialog).getByText('admin.ops.alertRules.hints.groupRequired')).toBeInTheDocument()
  })
