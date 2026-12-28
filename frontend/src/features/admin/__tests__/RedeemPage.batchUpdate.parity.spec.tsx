import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import RedeemPage from '../RedeemPage'

const api = vi.hoisted(() => ({
  list: vi.fn(), generate: vi.fn(), delete: vi.fn(), batchDelete: vi.fn(), batchUpdate: vi.fn(), exportCodes: vi.fn(),
  getPlans: vi.fn(), getAllGroups: vi.fn(), showSuccess: vi.fn(), showError: vi.fn(), showInfo: vi.fn(), copy: vi.fn(),
}))
vi.mock('@/api/admin/redeem', () => ({ default: api }))
vi.mock('@/api/admin/groups', () => ({ default: { getAll: api.getAllGroups } }))
vi.mock('@/api/admin/payment', () => ({ default: { getPlans: api.getPlans }, adminPaymentAPI: { getPlans: api.getPlans } }))
vi.mock('@/composables/useClipboard', () => ({ useClipboard: () => ({ copied: false, copyToClipboard: api.copy }) }))
vi.mock('@/stores/app', () => {
  const state = { showSuccess: api.showSuccess, showError: api.showError, showInfo: api.showInfo, showToast: vi.fn() }
  const useAppStore = (selector: (s: typeof state) => unknown) => selector(state)
  Object.assign(useAppStore, { getState: () => state })
  return { useAppStore }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/components/common/DateTimePicker', () => ({ DateTimePicker: ({ value, onChange, 'aria-label': label }: { value: string; onChange: (value: string) => void; 'aria-label': string }) => <input aria-label={label} value={value} onChange={event => onChange(event.target.value)} /> }))

const form = () => document.getElementById('generate-redeem-codes-form') as HTMLFormElement
const triggers = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLElement>('.select-trigger'))
const triggerWithValue = (root: ParentNode, value: string) => triggers(root).find(trigger => trigger.querySelector('.select-value')?.textContent?.trim() === value)!
const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
async function choose(trigger: HTMLElement, optionName: string | RegExp) {
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('option', { name: optionName }))
  await act(async () => { await Promise.resolve() })
}
async function openGenerate() {
  await click(screen.getByRole('button', { name: 'admin.redeem.generateCodes' }))
  await screen.findByText('admin.redeem.generateCodesTitle')
}
const code = (id: number, over: Record<string, unknown> = {}) => ({
  id, code: `CODE-${id}`, type: 'balance', value: 10, status: 'unused', used_by: null, used_at: null,
  created_at: '2026-01-01T00:00:00Z', expires_at: null, ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  document.body.innerHTML = ''
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  api.list.mockResolvedValue({ items: [code(1), code(2)], total: 2, page: 1, page_size: 20, pages: 1 })
  api.generate.mockResolvedValue([code(10), code(11)])
  api.delete.mockResolvedValue({})
  api.batchDelete.mockResolvedValue({ deleted: 2 })
  api.batchUpdate.mockResolvedValue({ updated: 1, message: 'ok' })
  api.exportCodes.mockResolvedValue(new Blob(['csv']))
  api.getPlans.mockResolvedValue({ data: [{ id: 7, name: 'Frozen plan', price: 25, currency: 'USD', for_sale: false }] })
  api.getAllGroups.mockResolvedValue([
    { id: 1, name: 'Subscription group', platform: 'openai', subscription_type: 'subscription', rate_multiplier: 2, status: 'active' },
    { id: 2, name: 'Balance group', platform: 'anthropic', subscription_type: 'standard', rate_multiplier: 1, status: 'active' },
  ])
  api.copy.mockResolvedValue(true)
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn(() => 'blob:test') })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
})

describe('admin RedeemPage', () => {
  it('renders redeem row variants, selection, clipboard feedback, paging and sorting', async () => {
    const codeRows = [
      { id: 1, code: 'BAL-1', type: 'balance', value: 10, status: 'unused', used_by: null, used_at: null, created_at: '2026-01-01T00:00:00Z', expires_at: null, generate_order: true, order_amount: 12, order_currency: 'USD', order_plan_name: 'Plan X', affiliate_principal: 3, affiliate_currency: 'CNY' },
      { id: 2, code: 'GRP-1', type: 'group_balance', value: 25.5, status: 'used', used_by: 9, used_at: '2026-01-02T00:00:00Z', created_at: '2026-01-01T00:00:00Z', expires_at: '2026-02-01T00:00:00Z', group: { id: 1, name: 'Group A' }, balance_expires_at: '2026-03-01T00:00:00Z', user: { id: 9, email: 'u@test.com' } },
      { id: 3, code: 'GRP-2', type: 'group_balance', value: 5, status: 'expired', used_by: 8, used_at: null, created_at: '2026-01-01T00:00:00Z', expires_at: null, group: { id: 2, name: 'Group B' }, balance_expires_at: null },
      { id: 4, code: 'SUB-1', type: 'subscription', value: 0, status: 'disabled', used_by: null, used_at: null, created_at: '2026-01-01T00:00:00Z', expires_at: '2026-02-01T00:00:00Z', group: { id: 3, name: 'Group C' }, validity_days: 0 },
      { id: 5, code: 'CON-1', type: 'concurrency', value: 4, status: 'unused', used_by: null, used_at: null, created_at: '2026-01-01T00:00:00Z', expires_at: null },
    ]
    api.list.mockResolvedValue({ items: codeRows, total: 45, page: 1, page_size: 20, pages: 3 })
    api.copy.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    render(<RedeemPage />)
    await screen.findByText('BAL-1')
    const text = document.body.textContent ?? ''
    for (const expected of ['featureExtensions.redeemOrder', 'Plan X', 'admin.redeem.affiliatePrincipal', '$10.00', 'Group A', 'admin.redeem.balanceExpiresAt', 'admin.redeem.neverExpires', 'Group B', 'admin.redeem.days', 'u@test.com', 'admin.redeem.userPrefix', '-']) {
      expect(text).toContain(expected)
    }

    const firstRow = screen.getByText('BAL-1').closest('tr') as HTMLElement
    const copyButton = firstRow.querySelector<HTMLButtonElement>('button[title="keys.copyToClipboard"]')!
    await click(copyButton)
    await waitFor(() => expect(api.copy).toHaveBeenCalledWith('BAL-1', 'admin.redeem.copied'))
    expect(firstRow.querySelector<HTMLButtonElement>('button[title="admin.redeem.copied"]')).not.toBeNull()

    const rowCheckbox = document.querySelector<HTMLInputElement>('[data-test="select-code"]')!
    fireEvent.click(rowCheckbox)
    expect(await screen.findByText('admin.redeem.selectedCount')).toBeInTheDocument()
    const selectAll = document.querySelector<HTMLInputElement>('[data-test="select-all-codes"]')!
    fireEvent.click(selectAll)
    await waitFor(() => expect(document.querySelectorAll<HTMLInputElement>('[data-test="select-code"]:checked')).toHaveLength(5))
    fireEvent.click(selectAll)
    await waitFor(() => expect(document.querySelectorAll<HTMLInputElement>('[data-test="select-code"]:checked')).toHaveLength(0))
    expect(screen.queryByText('admin.redeem.selectedCount')).toBeNull()

    const listCallsBeforePage = api.list.mock.calls.length
    await click(within(document.querySelector('.pagination-pages') as HTMLElement).getByText('2'))
    await waitFor(() => expect(api.list.mock.calls.length).toBeGreaterThan(listCallsBeforePage))
    expect(api.list.mock.calls.at(-1)![0]).toBe(2)

    const statusHeader = document.querySelector<HTMLElement>('thead th[data-field="status"]')!
    fireEvent.click(statusHeader)
    await waitFor(() => expect(api.list.mock.calls.at(-1)![2]).toEqual(expect.objectContaining({ sort_by: 'status', sort_order: 'asc' })))

    const filterSelects = screen.getAllByRole('combobox').slice(0, 2)
    await choose(filterSelects[1]!, 'admin.redeem.unused')
    expect(await screen.findByRole('button', { name: 'admin.redeem.deleteAllUnused' })).toBeInTheDocument()
  })

  it('handles search and loading races, load failures and abort on unmount', async () => {
    let resolveFirst!: (value: unknown) => void
    api.list
      .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve }))
      .mockResolvedValueOnce({ items: [], total: 0, page: 1, page_size: 20, pages: 0 })
    const view = render(<RedeemPage />)
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(1))
    const firstSignal = api.list.mock.calls[0]![3].signal as AbortSignal
    fireEvent.input(screen.getByPlaceholderText('admin.redeem.searchCodes'), { target: { value: 'new' } })
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2), { timeout: 2000 })
    expect(firstSignal.aborted).toBe(true)
    await act(async () => { resolveFirst({ items: [{ id: 9, code: 'OLD' }], total: 1, page: 1, page_size: 20, pages: 1 }) })
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByText('OLD')).toBeNull()

    api.list.mockReset()
    api.list
      .mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      .mockRejectedValueOnce(Object.assign(new Error('cancelled'), { code: 'ERR_CANCELED' }))
      .mockRejectedValueOnce(new Error('load boom'))
    api.showError.mockClear()
    await click(screen.getByTitle('common.refresh'))
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByTitle('common.refresh').querySelector('.animate-spin')).toBeNull())
    expect(api.showError).not.toHaveBeenCalledWith('admin.redeem.failedToLoad')
    await click(screen.getByTitle('common.refresh'))
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByTitle('common.refresh').querySelector('.animate-spin')).toBeNull())
    expect(api.showError).not.toHaveBeenCalledWith('admin.redeem.failedToLoad')
    await click(screen.getByTitle('common.refresh'))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('admin.redeem.failedToLoad'))
    expect(console.error).toHaveBeenCalled()

    api.list.mockImplementationOnce(() => new Promise(() => {}))
    await click(screen.getByTitle('common.refresh'))
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(4))
    const pendingSignal = api.list.mock.calls.at(-1)![3].signal as AbortSignal
    view.unmount()
    expect(pendingSignal.aborted).toBe(true)
  })

  it('covers generation dialog branches, plan loading failures and expiry rules', async () => {
    api.getAllGroups.mockRejectedValueOnce(new Error('groups failed'))
    const first = render(<RedeemPage />)
    await screen.findByText('CODE-1')
    await waitFor(() => expect(console.error).toHaveBeenCalled())
    first.unmount()

    api.getAllGroups.mockResolvedValueOnce([
      { id: 1, name: 'Subscription group', platform: 'openai', subscription_type: 'subscription', rate_multiplier: 2, status: 'active' },
      { id: 2, name: 'Balance group', platform: 'anthropic', subscription_type: 'standard', rate_multiplier: 1, status: 'active' },
    ])
    api.getPlans.mockRejectedValueOnce(new Error('plans failed'))
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    await openGenerate()
    await waitFor(() => expect(api.getPlans).toHaveBeenCalled())
    expect(screen.getByRole('dialog', { name: 'admin.redeem.generateCodesTitle' })).toBeInTheDocument()

    await choose(triggerWithValue(form(), 'admin.redeem.balance'), 'admin.redeem.invitation')
    expect(form().textContent).not.toContain('admin.redeem.amount')
    await choose(triggerWithValue(form(), 'admin.redeem.invitation'), 'admin.redeem.balance')
    const amountLabel = Array.from(form().querySelectorAll('label')).find(label => label.textContent?.includes('admin.redeem.amount'))
    expect(amountLabel?.parentElement?.querySelector<HTMLInputElement>('input[type="number"]')).toHaveValue(10)

    await choose(triggerWithValue(form(), 'admin.redeem.balance'), 'admin.redeem.subscription')
    fireEvent.submit(form())
    expect(api.showError).toHaveBeenLastCalledWith('admin.redeem.groupRequired')
    await choose(triggerWithValue(form(), 'featureExtensions.noOrder'), 'featureExtensions.withOrder')
    fireEvent.submit(form())
    expect(api.showError).toHaveBeenLastCalledWith('featureExtensions.selectPlan')
    await choose(triggerWithValue(form(), 'admin.redeem.subscription'), 'admin.redeem.balance')
    const orderTrigger = triggers(form()).find(trigger => trigger.querySelector('.select-value')?.textContent?.trim() === 'featureExtensions.withOrder')
    if (orderTrigger) await choose(orderTrigger, 'featureExtensions.noOrder')
    fireEvent.click(screen.getByRole('button', { name: 'admin.redeem.customExpiry' }))
    const customExpiry = screen.getByPlaceholderText('admin.redeem.customExpiryDays')
    fireEvent.change(customExpiry, { target: { value: '0' } })
    fireEvent.submit(form())
    expect(api.showError).toHaveBeenLastCalledWith('admin.redeem.expiryDaysRequired')

    await choose(triggerWithValue(form(), 'admin.redeem.balancePurposeGeneral'), 'admin.redeem.balancePurposeGroup')
    fireEvent.submit(form())
    expect(api.showError).toHaveBeenLastCalledWith('admin.redeem.groupBalanceGroupRequired')
    await choose(triggerWithValue(form(), 'admin.redeem.groupBalanceGroupPlaceholder'), /Balance group/)
    const validity = Array.from(form().querySelectorAll<HTMLInputElement>('input[type="number"]')).find(input => input.placeholder.includes('groupBalancePermanentPlaceholder'))!
    fireEvent.change(validity, { target: { value: '0' } })
    fireEvent.submit(form())
    expect(api.showError).toHaveBeenLastCalledWith('admin.redeem.groupBalanceValidityInvalid')
    fireEvent.change(validity, { target: { value: '1.5' } })
    fireEvent.submit(form())
    expect(api.showError).toHaveBeenLastCalledWith('admin.redeem.groupBalanceValidityInvalid')
    fireEvent.change(validity, { target: { value: '' } })
    const presetButtons = Array.from(form().querySelectorAll<HTMLButtonElement>('button')).filter(button => button.textContent?.includes('admin.redeem.expiryPresetDays'))
    expect(presetButtons.length).toBe(3)
    fireEvent.click(presetButtons[2]!)
    api.generate.mockResolvedValueOnce([{ id: 1, code: 'NEW' }])
    fireEvent.submit(form())
    await waitFor(() => expect(api.generate).toHaveBeenLastCalledWith(
      1, 'group_balance', 10, 2, 0, 7,
      { generate_order: false, order_currency: 'CNY', order_plan_id: null },
    ))

    expect(await screen.findByRole('dialog', { name: 'admin.redeem.generatedSuccessfully' })).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'admin.redeem.download' }))
    expect(URL.createObjectURL).toHaveBeenCalled()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test')
    await click(screen.getByRole('button', { name: 'Close modal' }))
    expect(screen.queryByRole('dialog', { name: 'admin.redeem.generatedSuccessfully' })).toBeNull()
  })

  it('handles generation failure fallbacks and batch open with empty selection', async () => {
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    const batchButton = document.querySelector<HTMLButtonElement>('[data-test="batch-update-open"]')!
    expect(batchButton).toBeDisabled()
    fireEvent.click(batchButton)
    expect(screen.queryByRole('dialog')).toBeNull()

    await openGenerate()
    api.generate.mockRejectedValueOnce({ response: { data: { detail: 'detail generate' } } })
    fireEvent.submit(form())
    await waitFor(() => expect(api.showError).toHaveBeenLastCalledWith('detail generate'))
    api.generate.mockRejectedValueOnce(new Error('no detail'))
    fireEvent.submit(form())
    await waitFor(() => expect(api.showError).toHaveBeenLastCalledWith('admin.redeem.failedToGenerate'))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'admin.redeem.generateCodesTitle' })).getByRole('button', { name: 'common.cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'admin.redeem.generateCodesTitle' })).toBeNull())

    const deleteButton = screen.getByText('CODE-1').closest('tr')!.querySelector<HTMLButtonElement>('button.table-action-danger')!
    await click(deleteButton)
    api.delete.mockRejectedValueOnce(new Error('no detail'))
    await click(within(screen.getByRole('dialog', { name: 'admin.redeem.deleteCode' })).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(api.showError).toHaveBeenLastCalledWith('admin.redeem.failedToDelete'))
    await click(within(screen.getByRole('dialog', { name: 'admin.redeem.deleteCode' })).getByRole('button', { name: 'common.cancel' }))

    const filterSelects = screen.getAllByRole('combobox').slice(0, 2)
    await choose(filterSelects[1]!, 'admin.redeem.unused')
    await click(await screen.findByRole('button', { name: 'admin.redeem.deleteAllUnused' }))
    api.batchDelete.mockRejectedValueOnce(new Error('no detail'))
    await click(within(screen.getByRole('dialog', { name: 'admin.redeem.deleteAllUnused' })).getByRole('button', { name: 'admin.redeem.deleteAll' }))
    await waitFor(() => expect(api.showError).toHaveBeenLastCalledWith('admin.redeem.failedToDeleteUnused'))
    await click(within(screen.getByRole('dialog', { name: 'admin.redeem.deleteAllUnused' })).getByRole('button', { name: 'common.cancel' }))

    api.exportCodes.mockRejectedValueOnce(new Error('no detail'))
    await click(screen.getByRole('button', { name: 'admin.redeem.exportCsv' }))
    await waitFor(() => expect(api.showError).toHaveBeenLastCalledWith('admin.redeem.failedToExport'))

    api.list.mockResolvedValue({ items: [code(1)], total: 1, page: 1, page_size: 20, pages: 1 })
    fireEvent.click(document.querySelector<HTMLInputElement>('[data-test="select-code"]')!)
    await waitFor(() => expect(screen.getByText('admin.redeem.selectedCount')).toBeInTheDocument())
    await click(document.querySelector<HTMLElement>('[data-test="batch-update-open"]')!)
    const batchForm = await waitFor(() => document.querySelector<HTMLFormElement>('[data-test="batch-update-form"]')!)
    fireEvent.click(document.querySelector<HTMLInputElement>('[data-test="batch-field-status"]')!)
    api.batchUpdate.mockRejectedValueOnce(new Error('no detail'))
    fireEvent.submit(batchForm)
    await waitFor(() => expect(api.showError).toHaveBeenLastCalledWith('admin.redeem.failedToBatchUpdate'))
  })
})
