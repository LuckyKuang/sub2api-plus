import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import RedeemPage from '../RedeemPage'

const api = vi.hoisted(() => ({
  list: vi.fn(), generate: vi.fn(), delete: vi.fn(), batchDelete: vi.fn(), batchUpdate: vi.fn(), exportCodes: vi.fn(),
  getPlans: vi.fn(), getAllGroups: vi.fn(), showSuccess: vi.fn(), showError: vi.fn(), showInfo: vi.fn(),
}))
vi.mock('@/api/admin/redeem', () => ({ default: api }))
vi.mock('@/api/admin/groups', () => ({ default: { getAll: api.getAllGroups } }))
vi.mock('@/api/admin/payment', () => ({ default: { getPlans: api.getPlans }, adminPaymentAPI: { getPlans: api.getPlans } }))
vi.mock('@/composables/useClipboard', () => ({ useClipboard: () => ({ copied: false, copyToClipboard: vi.fn() }) }))
vi.mock('@/stores/app', () => {
  const state = { showSuccess: api.showSuccess, showError: api.showError, showInfo: api.showInfo, showToast: vi.fn() }
  const useAppStore = (selector: (s: typeof state) => unknown) => selector(state)
  Object.assign(useAppStore, { getState: () => state })
  return { useAppStore }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const form = () => document.getElementById('generate-redeem-codes-form') as HTMLFormElement
const triggers = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLElement>('.select-trigger'))
const triggerWithValue = (root: ParentNode, value: string) => triggers(root).find(trigger => trigger.querySelector('.select-value')?.textContent?.trim() === value)!

async function choose(trigger: HTMLElement, optionName: string | RegExp) {
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('option', { name: optionName }))
  await act(async () => { await Promise.resolve() })
}

async function openGenerate() {
  fireEvent.click(screen.getByRole('button', { name: 'admin.redeem.generateCodes' }))
  await waitFor(() => expect(api.getPlans).toHaveBeenCalled())
  await screen.findByText('admin.redeem.generateCodesTitle')
}

describe('admin RedeemPage', () => {
  beforeEach(() => {
    localStorage.clear()
    document.body.innerHTML = ''
    vi.clearAllMocks()
    api.generate.mockResolvedValue([])
    api.getPlans.mockResolvedValue({ data: [{ id: 7, name: 'Frozen plan', price: 25, currency: 'USD', for_sale: false }] })
    api.getAllGroups.mockResolvedValue([])
    api.list.mockResolvedValue({
      items: [
        { id: 1, code: 'CODE-1', type: 'balance', value: 10, status: 'unused', used_by: null, used_at: null, created_at: '2026-01-01T00:00:00Z', expires_at: null },
        { id: 2, code: 'CODE-2', type: 'balance', value: 20, status: 'unused', used_by: null, used_at: null, created_at: '2026-01-01T00:00:00Z', expires_at: null },
      ],
      total: 2, page: 1, page_size: 20, pages: 1,
    })
    api.batchUpdate.mockResolvedValue({ updated: 1, message: 'ok' })
  })

  it('defaults to no order and CNY, with an explicit balance currency choice', async () => {
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    await openGenerate()
    const orderSelect = () => triggerWithValue(form(), 'featureExtensions.noOrder')
    expect(orderSelect().querySelector('.select-value')?.textContent?.trim()).toBe('featureExtensions.noOrder')
    await choose(orderSelect(), 'featureExtensions.withOrder')
    const currency = () => triggerWithValue(form(), 'CNY')
    expect(currency().querySelector('.select-value')?.textContent?.trim()).toBe('CNY')
    await choose(currency(), 'USD')
    fireEvent.submit(form())
    await waitFor(() => expect(api.generate).toHaveBeenCalledWith(
      1, 'balance', 10, undefined, undefined, undefined,
      expect.objectContaining({ generate_order: true, order_currency: 'USD', order_plan_id: null }),
    ))
  })

  it('generates a subscription from the selected plan without stale entitlement fields', async () => {
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    await openGenerate()
    await choose(triggerWithValue(form(), 'admin.redeem.balance'), 'admin.redeem.subscription')
    await choose(triggerWithValue(form(), 'featureExtensions.noOrder'), 'featureExtensions.withOrder')
    await waitFor(() => expect(triggerWithValue(form(), 'featureExtensions.selectPlan')).toBeTruthy())
    await choose(triggerWithValue(form(), 'featureExtensions.selectPlan'), /Frozen plan/)
    await waitFor(() => expect(form().textContent).toContain('featureExtensions.planSnapshot'))
    expect(form().textContent).not.toContain('admin.redeem.validityDays')
    fireEvent.submit(form())
    await waitFor(() => expect(api.generate).toHaveBeenCalledWith(
      1, 'subscription', 10, undefined, undefined, undefined,
      expect.objectContaining({ generate_order: true, order_currency: 'CNY', order_plan_id: 7 }),
    ))
  })

  it('clears the order option when changing to an unsupported code type', async () => {
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    await openGenerate()
    await choose(triggerWithValue(form(), 'featureExtensions.noOrder'), 'featureExtensions.withOrder')
    await choose(triggerWithValue(form(), 'admin.redeem.balance'), 'admin.redeem.concurrency')
    expect(form().textContent).not.toContain('featureExtensions.generateOrder')
    fireEvent.submit(form())
    await waitFor(() => expect(api.generate).toHaveBeenCalledWith(
      1, 'concurrency', 10, undefined, undefined, undefined,
      expect.objectContaining({ generate_order: false, order_currency: 'CNY', order_plan_id: null }),
    ))
  })

  it('keeps the generation draft and avoids a result dialog or list refresh when generation fails', async () => {
    api.generate.mockRejectedValueOnce({ response: { data: { detail: 'quota exhausted' } } })
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    await openGenerate()
    fireEvent.change(document.querySelector<HTMLInputElement>('#generate-redeem-codes-form input[type="number"]')!, { target: { value: '42' } })
    fireEvent.submit(form())
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('quota exhausted'))
    expect(screen.getByRole('dialog', { name: 'admin.redeem.generateCodesTitle' })).toBeVisible()
    expect(document.querySelector<HTMLInputElement>('#generate-redeem-codes-form input[type="number"]')).toHaveValue(42)
    expect(screen.queryByText('admin.redeem.generatedSuccessfully')).not.toBeInTheDocument()
    expect(api.list).toHaveBeenCalledTimes(1)
  })

  it('cancels generation without writing and retains the draft for a retry', async () => {
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    await openGenerate()
    fireEvent.change(document.querySelector<HTMLInputElement>('#generate-redeem-codes-form input[type="number"]')!, { target: { value: '42' } })
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(api.generate).not.toHaveBeenCalled()
    await openGenerate()
    expect(document.querySelector<HTMLInputElement>('#generate-redeem-codes-form input[type="number"]')).toHaveValue(42)
  })

  it('rejects custom expiry 0 before generating a code', async () => {
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    await openGenerate()
    fireEvent.click(screen.getByRole('button', { name: 'admin.redeem.customExpiry' }))
    fireEvent.change(screen.getByPlaceholderText('admin.redeem.customExpiryDays'), { target: { value: '0' } })
    fireEvent.submit(form())
    await waitFor(() => expect(api.showError).toHaveBeenCalledWith('admin.redeem.expiryDaysRequired'))
    expect(api.generate).not.toHaveBeenCalled()
  })

  it('uses native expiry bounds to block values above 3650 without generating', async () => {
    render(<RedeemPage />)
    await screen.findByText('CODE-1')
    await openGenerate()
    fireEvent.click(screen.getByRole('button', { name: 'admin.redeem.customExpiry' }))
    const expiry = screen.getByPlaceholderText('admin.redeem.customExpiryDays')
    fireEvent.change(expiry, { target: { value: '3651' } })
    expect(expiry).toBeInvalid()
    fireEvent.click(screen.getByRole('button', { name: 'admin.redeem.generate' }))
    expect(api.generate).not.toHaveBeenCalled()
  })

  it('ignores an obsolete list response after a newer search is issued', async () => {
    let resolveOld!: (value: object) => void
    api.list.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve }))
    render(<RedeemPage />)
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(1))
    api.list.mockResolvedValueOnce({ items: [{ id: 9, code: 'NEW-CODE', type: 'balance', value: 1, status: 'unused', created_at: '' }], total: 1, pages: 1 })
    fireEvent.input(screen.getByPlaceholderText('admin.redeem.searchCodes'), { target: { value: 'new' } })
    expect(await screen.findByText('NEW-CODE')).toBeInTheDocument()
    await act(async () => { resolveOld({ items: [{ id: 1, code: 'OLD-CODE', type: 'balance', value: 1, status: 'unused', created_at: '' }], total: 1, pages: 1 }) })
    expect(screen.queryByText('OLD-CODE')).not.toBeInTheDocument()
    expect(screen.getByText('NEW-CODE')).toBeInTheDocument()
  })

  it('submits only checked fields for selected redeem codes', async () => {
    render(<RedeemPage />)
    const rowCheckbox = await waitFor(() => {
      const boxes = document.querySelectorAll<HTMLInputElement>('[data-test="select-code"]')
      expect(boxes.length).toBeGreaterThan(0)
      return boxes[0]!
    })
    fireEvent.click(rowCheckbox)
    fireEvent.click(document.querySelector<HTMLElement>('[data-test="batch-update-open"]')!)
    const batchForm = await waitFor(() => {
      const element = document.querySelector<HTMLFormElement>('[data-test="batch-update-form"]')
      expect(element).toBeTruthy()
      return element!
    })
    fireEvent.click(document.querySelector<HTMLInputElement>('[data-test="batch-field-status"]')!)
    await waitFor(() => expect(document.querySelector('[data-test="batch-status-select"]')).toBeTruthy())
    fireEvent.click(document.querySelector<HTMLElement>('[data-test="batch-status-select"]')!)
    fireEvent.click(await screen.findByRole('option', { name: 'admin.redeem.status.disabled' }))
    fireEvent.click(document.querySelector<HTMLInputElement>('[data-test="batch-field-notes"]')!)
    const notes = await waitFor(() => {
      const element = document.querySelector<HTMLTextAreaElement>('[data-test="batch-notes-input"]')
      expect(element).toBeTruthy()
      return element!
    })
    fireEvent.change(notes, { target: { value: 'maintenance' } })
    fireEvent.submit(batchForm)
    await waitFor(() => expect(api.batchUpdate).toHaveBeenCalledWith([1], { status: 'disabled', notes: 'maintenance' }))
    expect(api.showSuccess).toHaveBeenCalledWith('admin.redeem.batchUpdateSuccess')
  })
})
