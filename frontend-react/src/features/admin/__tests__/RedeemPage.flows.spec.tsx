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
async function choose(trigger: HTMLElement, optionName: string | RegExp) {
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('option', { name: optionName }))
  await act(async () => { await Promise.resolve() })
}
const code = (id: number, over: Record<string, unknown> = {}) => ({
  id, code: `CODE-${id}`, type: 'balance', value: 10, status: 'unused', used_by: null, used_at: null,
  created_at: '2026-01-01T00:00:00Z', expires_at: null, ...over,
})
const page = (items = [code(1), code(2)], extra: Record<string, unknown> = {}) => ({ items, total: items.length, page: 1, page_size: 20, pages: 1, ...extra })

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  document.body.innerHTML = ''
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  api.list.mockResolvedValue(page())
  api.generate.mockResolvedValue([code(10), code(11)])
  api.delete.mockResolvedValue({})
  api.batchDelete.mockResolvedValue({ deleted: 2 })
  api.batchUpdate.mockResolvedValue({ updated: 2, message: 'ok' })
  api.exportCodes.mockResolvedValue(new Blob(['csv']))
  api.getPlans.mockResolvedValue({ data: [{ id: 7, name: 'Plan', price: 25, currency: 'USD', for_sale: true }] })
  api.getAllGroups.mockResolvedValue([
    { id: 1, name: 'Subscription group', platform: 'openai', subscription_type: 'subscription', rate_multiplier: 2, status: 'active' },
    { id: 2, name: 'Balance group', platform: 'anthropic', subscription_type: 'standard', rate_multiplier: 1, status: 'active' },
  ])
  api.copy.mockResolvedValue(true)
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn(() => 'blob:test') })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
})

describe('RedeemPage list, filters and export', () => {
  it('loads, filters, sorts, paginates, refreshes and reports failures', async () => {
    api.list.mockResolvedValue(page([code(1), code(2)], { total: 40, pages: 2 }))
    render(<RedeemPage />)
    expect(await screen.findByText('CODE-1')).toBeInTheDocument()
    expect(api.list).toHaveBeenCalledWith(1, 20, { type: undefined, status: undefined, search: undefined, sort_by: 'id', sort_order: 'desc' }, { signal: expect.any(AbortSignal) })
    const filterSelects = screen.getAllByRole('combobox').slice(0, 2)
    await choose(filterSelects[0]!, 'admin.redeem.balance')
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ type: 'balance' }), expect.anything()))
    await choose(filterSelects[1]!, 'admin.redeem.unused')
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ status: 'unused' }), expect.anything()))
    expect(screen.getByRole('button', { name: 'admin.redeem.deleteAllUnused' })).toBeInTheDocument()
    await click(screen.getByTitle('common.refresh'))
    await waitFor(() => expect(api.list.mock.calls.length).toBeGreaterThanOrEqual(4))

    api.list.mockRejectedValueOnce(new Error('offline'))
    await click(screen.getByTitle('common.refresh'))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('admin.redeem.failedToLoad'))
  })

  it('exports the current filtered view as CSV and reports export failures', async () => {
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    await click(screen.getByRole('button', { name: 'admin.redeem.exportCsv' }))
    await waitFor(() => expect(api.exportCodes).toHaveBeenCalledWith({ type: undefined, status: undefined, search: undefined, sort_by: 'id', sort_order: 'desc' }))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.redeem.codesExported')
    api.exportCodes.mockRejectedValueOnce({ response: { data: { detail: 'export denied' } } })
    await click(screen.getByRole('button', { name: 'admin.redeem.exportCsv' }))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('export denied'))
  })

  it('copies a row code and selects all visible codes', async () => {
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    const copyButton = screen.getAllByTitle('keys.copyToClipboard')[0]!
    await click(copyButton)
    expect(api.copy).toHaveBeenCalledWith('CODE-1', 'admin.redeem.copied')
    await click(document.querySelector<HTMLInputElement>('[data-test="select-all-codes"]')!)
    await waitFor(() => expect(screen.getByText('admin.redeem.selectedCount')).toBeInTheDocument())
    await click(screen.getByRole('button', { name: 'admin.redeem.clearSelection' }))
    await waitFor(() => expect(screen.queryByText('admin.redeem.selectedCount')).toBeNull())
  })

  it('deletes one unused code or all unused codes with confirmations and failures', async () => {
    api.list.mockResolvedValue(page([code(1), code(2)]))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    await click(screen.getAllByRole('button', { name: 'common.delete' })[0]!)
    const dialog = screen.getByRole('dialog', { name: 'admin.redeem.deleteCode' })
    await click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    expect(api.delete).not.toHaveBeenCalled()
    await click(screen.getAllByRole('button', { name: 'common.delete' })[0]!)
    await click(within(screen.getByRole('dialog', { name: 'admin.redeem.deleteCode' })).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith(1))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.redeem.codeDeleted')
    api.delete.mockRejectedValueOnce({ response: { data: { detail: 'delete denied' } } })
    await click(screen.getAllByRole('button', { name: 'common.delete' })[0]!)
    await click(within(screen.getByRole('dialog', { name: 'admin.redeem.deleteCode' })).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('delete denied'))
  })
})

describe('RedeemPage generation flows', () => {
  async function openGenerate() {
    await click(screen.getByRole('button', { name: 'admin.redeem.generateCodes' }))
    await screen.findByText('admin.redeem.generateCodesTitle')
  }

  it('validates subscription/group balance requirements and affiliate principal before generating', async () => {
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    await openGenerate()
    await choose(triggerWithValue(form(), 'admin.redeem.balance'), 'admin.redeem.subscription')
    fireEvent.submit(form())
    expect(api.showError).toHaveBeenCalledWith('admin.redeem.groupRequired')
    await choose(triggerWithValue(form(), 'featureExtensions.noOrder'), 'featureExtensions.withOrder')
    fireEvent.submit(form())
    expect(api.showError).toHaveBeenCalledWith('featureExtensions.selectPlan')
    await choose(triggerWithValue(form(), 'featureExtensions.selectPlan'), /Plan/)
    // Affiliate principal must be a positive decimal with at most two fractional digits.
    fireEvent.change(document.querySelector<HTMLInputElement>('#redeem-affiliate-principal')!, { target: { value: '-5' } })
    fireEvent.submit(form())
    expect(api.showError).toHaveBeenCalledWith('admin.redeem.affiliatePrincipalInvalid')
    fireEvent.change(document.querySelector<HTMLInputElement>('#redeem-affiliate-principal')!, { target: { value: '12.50' } })
    fireEvent.submit(form())
    await waitFor(() => expect(api.generate).toHaveBeenCalledWith(
      1, 'subscription', 10, undefined, undefined, undefined,
      { generate_order: true, affiliate_principal: 12.5, affiliate_currency: 'CNY', order_currency: 'CNY', order_plan_id: 7 },
    ))
  })

  it('generates group balance codes with validity checks and subscription codes with group/validity', async () => {
    api.generate.mockResolvedValue([code(10, { code: 'GEN-1' })])
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    await openGenerate()
    await choose(triggerWithValue(form(), 'admin.redeem.balancePurposeGeneral'), 'admin.redeem.balancePurposeGroup')
    fireEvent.submit(form())
    expect(api.showError).toHaveBeenCalledWith('admin.redeem.groupBalanceGroupRequired')
    const groupSelect = triggerWithValue(form(), 'admin.redeem.groupBalanceGroupPlaceholder')
    await choose(groupSelect, /Balance group/)
    const validity = form().querySelectorAll<HTMLInputElement>('input[type="number"]')
    const validityInput = Array.from(validity).find(input => input.placeholder.includes('groupBalancePermanentPlaceholder'))
    fireEvent.change(validityInput!, { target: { value: '99999' } })
    fireEvent.submit(form())
    expect(api.showError).toHaveBeenCalledWith('admin.redeem.groupBalanceValidityInvalid')
    fireEvent.change(validityInput!, { target: { value: '30' } })
    fireEvent.submit(form())
    await waitFor(() => expect(api.generate).toHaveBeenLastCalledWith(1, 'group_balance', 10, 2, 30, undefined, expect.objectContaining({ generate_order: false })))

    await openGenerate()
    await choose(triggerWithValue(form(), 'admin.redeem.balance'), 'admin.redeem.subscription')
    await choose(triggerWithValue(form(), 'admin.redeem.selectGroupPlaceholder'), /Subscription group/)
    fireEvent.submit(form())
    await waitFor(() => expect(api.generate).toHaveBeenLastCalledWith(1, 'subscription', 10, 1, 30, undefined, expect.objectContaining({ generate_order: false, order_plan_id: null })))
  })

  it('uses the selected affiliate and order currencies for ordered codes', async () => {
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    await openGenerate()
    await choose(triggerWithValue(form(), 'featureExtensions.noOrder'), 'featureExtensions.withOrder')
    const selectForLabel = (text: string) => {
      const label = Array.from(form().querySelectorAll('label')).find(item => item.textContent?.includes(text))!
      return label.parentElement!.querySelector('.select-trigger') as HTMLElement
    }
    await choose(selectForLabel('featureExtensions.orderCurrency'), 'USD')
    await choose(selectForLabel('admin.redeem.affiliatePrincipalCurrency'), 'USD')
    fireEvent.change(document.querySelector<HTMLInputElement>('#redeem-affiliate-principal')!, { target: { value: '5' } })
    fireEvent.submit(form())
    await waitFor(() => expect(api.generate).toHaveBeenCalledWith(
      1, 'balance', 10, undefined, undefined, undefined,
      expect.objectContaining({ generate_order: true, order_currency: 'USD', affiliate_currency: 'USD', affiliate_principal: 5 }),
    ))
  })

  it('shows generated codes in the result dialog, copies/downloads them and resets on close', async () => {
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    await openGenerate()
    // Buttons are labeled by t(key) without interpolation for presets, so use all preset buttons and pick the 7-day one.
    const presetButtons = Array.from(form().querySelectorAll<HTMLButtonElement>('button')).filter(button => button.textContent?.includes('admin.redeem.expiryPresetDays'))
    expect(presetButtons.length).toBe(3)
    fireEvent.click(presetButtons[2]!)
    fireEvent.submit(form())
    expect(await screen.findByText('admin.redeem.generatedSuccessfully')).toBeInTheDocument()
    expect(document.querySelector<HTMLTextAreaElement>('[role="dialog"] textarea')!).toHaveValue('CODE-10\nCODE-11')
    await click(screen.getByRole('button', { name: 'admin.redeem.copyAll' }))
    expect(api.copy).toHaveBeenCalledWith('CODE-10\nCODE-11', 'admin.redeem.copied')
    await click(screen.getByRole('button', { name: 'admin.redeem.download' }))
    expect(URL.createObjectURL).toHaveBeenCalled()
    await click(screen.getByRole('button', { name: 'Close modal' }))
    expect(screen.queryByRole('dialog', { name: 'admin.redeem.generatedSuccessfully' })).toBeNull()
    expect(api.list.mock.calls.length).toBeGreaterThan(1)
  })

  it('deletes all unused codes only after fetching unused ids and closes when none exist', async () => {
    api.list.mockResolvedValueOnce(page([code(1)], { total: 1 }))
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    const filterSelects = screen.getAllByRole('combobox').slice(0, 2)
    await choose(filterSelects[1]!, 'admin.redeem.unused')
    await waitFor(() => expect(screen.getByRole('button', { name: 'admin.redeem.deleteAllUnused' })).toBeInTheDocument())
    api.list.mockResolvedValueOnce(page([code(1)], { total: 1 }))
    await click(screen.getByRole('button', { name: 'admin.redeem.deleteAllUnused' }))
    await click(within(screen.getByRole('dialog', { name: 'admin.redeem.deleteAllUnused' })).getByRole('button', { name: 'admin.redeem.deleteAll' }))
    await waitFor(() => expect(api.batchDelete).toHaveBeenCalledWith([1]))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.redeem.codesDeleted')
    api.list.mockResolvedValueOnce(page([], { total: 0 }))
    await click(screen.getByRole('button', { name: 'admin.redeem.deleteAllUnused' }))
    await click(within(screen.getByRole('dialog', { name: 'admin.redeem.deleteAllUnused' })).getByRole('button', { name: 'admin.redeem.deleteAll' }))
    await waitFor(() => expect(api.showInfo).toHaveBeenCalledWith('admin.redeem.noUnusedCodes'))
  })

  it('validates batch updates before writing and reports update failures', async () => {
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    const boxes = document.querySelectorAll<HTMLInputElement>('[data-test="select-code"]')
    fireEvent.click(boxes[0]!)
    await click(document.querySelector<HTMLElement>('[data-test="batch-update-open"]')!)
    const batchForm = document.querySelector<HTMLFormElement>('[data-test="batch-update-form"]')!
    fireEvent.submit(batchForm)
    expect(api.showError).toHaveBeenCalledWith('admin.redeem.noBatchFieldsSelected')
    const statusCheckbox = document.querySelector<HTMLInputElement>('[data-test="batch-field-status"]')!
    await click(statusCheckbox)
    await waitFor(() => expect(document.querySelector('[data-test="batch-status-select"]')).toBeTruthy())
    const expiresCheckbox = document.querySelectorAll<HTMLInputElement>('[data-test="batch-update-form"] input[type="checkbox"]')[1]!
    await click(expiresCheckbox)
    const expirySelects = Array.from(document.querySelectorAll<HTMLElement>('[data-test="batch-update-form"] .select-trigger'))
    await choose(expirySelects[expirySelects.length - 1]!, 'admin.redeem.customExpiry')
    const picker = document.querySelector<HTMLInputElement>('[aria-label="admin.redeem.batchFields.expiresAt"]')!
    fireEvent.change(picker, { target: { value: '' } })
    fireEvent.submit(document.querySelector<HTMLFormElement>('[data-test="batch-update-form"]')!)
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('admin.redeem.expiryDateRequired'))
    expect(api.batchUpdate).not.toHaveBeenCalled()
    const modeSelects = document.querySelectorAll<HTMLElement>('[data-test="batch-update-form"] .select-trigger')
    await choose(modeSelects[modeSelects.length - 1]!, 'admin.redeem.neverExpires')
    api.batchUpdate.mockRejectedValueOnce({ response: { data: { detail: 'batch denied' } } })
    fireEvent.submit(document.querySelector<HTMLFormElement>('[data-test="batch-update-form"]')!)
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('batch denied'))
    const dialog = screen.getByRole('dialog', { name: 'admin.redeem.batchUpdateTitle' })
    expect(dialog).toBeInTheDocument()
  })

  it('batch-updates notes and groups and closes dialogs through the overlay close control', async () => {
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    const boxes = document.querySelectorAll<HTMLInputElement>('[data-test="select-code"]')
    fireEvent.click(boxes[0]!)
    await click(document.querySelector<HTMLElement>('[data-test="batch-update-open"]')!)
    const labels = Array.from(document.querySelectorAll<HTMLLabelElement>('[data-test="batch-update-form"] label'))
    const notesCheckbox = labels.find(label => label.textContent?.includes('admin.redeem.batchFields.notes'))!.querySelector('input')!
    await click(notesCheckbox)
    const notes = document.querySelector<HTMLTextAreaElement>('[data-test="batch-notes-input"]')!
    fireEvent.change(notes, { target: { value: 'bulk note' } })
    const groupCheckbox = labels.find(label => label.textContent?.includes('admin.redeem.batchFields.group'))!.querySelector('input')!
    await click(groupCheckbox)
    const groupSelect = document.querySelector<HTMLElement>('[data-test="batch-update-form"] .select-trigger')!
    await choose(groupSelect, /Subscription group/)
    fireEvent.submit(document.querySelector<HTMLFormElement>('[data-test="batch-update-form"]')!)
    await waitFor(() => expect(api.batchUpdate).toHaveBeenCalledWith([1], expect.objectContaining({ notes: 'bulk note', group_id: 1 })))
    expect(api.showSuccess).toHaveBeenCalledWith(expect.stringContaining('admin.redeem.batchUpdateSuccess'))

    await click(screen.getByRole('button', { name: 'admin.redeem.generateCodes' }))
    const generateDialog = await screen.findByRole('dialog', { name: 'admin.redeem.generateCodesTitle' })
    fireEvent.click(within(generateDialog).getByRole('button', { name: 'Close modal' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'admin.redeem.generateCodesTitle' })).toBeNull())
  })
})

const click = async (el: Element) => { await act(async () => { fireEvent.click(el) }) }
