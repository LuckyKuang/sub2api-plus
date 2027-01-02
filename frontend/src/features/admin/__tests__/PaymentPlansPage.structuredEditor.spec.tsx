import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import PaymentPlansPage from '../PaymentPlansPage'

const paymentAPI = vi.hoisted(() => ({ getPlans: vi.fn(), getConfig: vi.fn(), createPlan: vi.fn(), updatePlan: vi.fn(), deletePlan: vi.fn() }))
const groupsAPI = vi.hoisted(() => ({ getAll: vi.fn() }))
vi.mock('@/api/admin/payment', () => ({ default: paymentAPI }))
vi.mock('@/api/admin/groups', () => ({ default: groupsAPI }))
import { initI18n, setLocale } from '@/i18n'
import { useAppStore } from '@/stores/app'

const showError = vi.fn()
beforeAll(async () => {
  await initI18n()
  await setLocale('en')
  useAppStore.setState({ showError, showSuccess: vi.fn() })
})

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
}
const plan = { id: 1, group_id: 2, name: 'Pro', description: 'Pro description', price: 10, original_price: 20, currency: 'USD', validity_days: 30, validity_unit: 'days', features: ['Feature'], for_sale: true, recommended: false, sort_order: 0 }

beforeEach(() => {
  vi.clearAllMocks()
  paymentAPI.getPlans.mockResolvedValue({ data: [plan] })
  paymentAPI.getConfig.mockResolvedValue({ data: { enabled: true } })
  paymentAPI.createPlan.mockResolvedValue({ data: plan })
  paymentAPI.updatePlan.mockResolvedValue({ data: plan })
  groupsAPI.getAll.mockResolvedValue([{ id: 2, name: 'Pro group', platform: 'openai', rate_multiplier: 1.5, subscription_type: 'subscription', daily_limit_usd: 0, weekly_limit_usd: null }])
})

// AdminPaymentPlansView and PlanEditDialog own the plan fields only. A subscription
// group is required. Zero and unlimited group limits are distinct read-only values.
// Never submit group limits, model scopes, generated catalog or unknown response
// fields. A failed availability update and an invalid price cannot change a plan.
async function chooseGroup(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('combobox', { name: 'Group' }))
  await user.click(await screen.findByRole('option', { name: 'Pro group — openai (1.5x)' }))
}
describe('structured subscription plan editor', () => {
  it('submits only plan fields and displays null and zero group limits distinctly', async () => {
    const user = userEvent.setup()
    render(<PaymentPlansPage />, { wrapper })
    await screen.findByText('Pro')
    await user.click(screen.getByRole('button', { name: 'Create Plan' }))
    await chooseGroup(user)
    await user.type(screen.getByLabelText(/^Plan Name/), 'Typed plan')
    await user.type(screen.getByLabelText(/^Plan Description/), 'Typed description')
    await user.clear(screen.getByLabelText(/^Price/))
    await user.type(screen.getByLabelText(/^Price/), '12.5')
    await user.type(screen.getByLabelText('Features'), 'First feature{Enter}Second feature')
    expect(screen.getByText('$0')).toBeVisible()
    expect(screen.getByText(/Weekly Limit/).parentElement).toHaveTextContent('Unlimited')
    expect(screen.queryByRole('textbox', { name: 'Supported model scopes' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(paymentAPI.createPlan).toHaveBeenCalled())
    expect(paymentAPI.createPlan).toHaveBeenCalledTimes(1)
    expect(paymentAPI.createPlan.mock.calls[0][0]).toEqual({
      group_id: 2, name: 'Typed plan', description: 'Typed description', price: 12.5, original_price: 0, currency: '',
      features: 'First feature\nSecond feature', validity_days: 30, validity_unit: 'days', sort_order: 0, for_sale: true, recommended: false,
    })
  })

  it('leaves unmanaged plan contract fields out of the edit request', async () => {
    paymentAPI.getPlans.mockResolvedValue({ data: [{ ...plan, future_plan_contract: { nested: ['keep'] } }] })
    const user = userEvent.setup()
    render(<PaymentPlansPage />, { wrapper })
    await screen.findByText('Pro')
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    await screen.findByLabelText(/^Plan Name/)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(paymentAPI.updatePlan).toHaveBeenCalled())
    expect(paymentAPI.updatePlan).toHaveBeenCalledWith(1, {
      group_id: 2, name: 'Pro', description: 'Pro description', price: 10, original_price: 20, currency: 'USD',
      features: 'Feature', validity_days: 30, validity_unit: 'days', sort_order: 0, for_sale: true, recommended: false,
    })
  })

  it('saves the recommended toggle from the plan editor', async () => {
    const user = userEvent.setup()
    render(<PaymentPlansPage />, { wrapper })
    await screen.findByText('Pro')
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    await screen.findByLabelText(/^Plan Name/)
    await user.click(screen.getByRole('switch', { name: 'Recommended' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(paymentAPI.updatePlan).toHaveBeenCalled())
    expect(paymentAPI.updatePlan.mock.calls[0][1]).toMatchObject({ recommended: true })
  })

  it('toggles the recommended flag from the plan list', async () => {
    const user = userEvent.setup()
    render(<PaymentPlansPage />, { wrapper })
    await screen.findByText('Pro')
    await user.click(screen.getByRole('switch', { name: 'Recommended Pro' }))
    await waitFor(() => expect(paymentAPI.updatePlan).toHaveBeenCalledWith(1, { recommended: true }))
  })

  it('rolls back availability when the update fails', async () => {
    paymentAPI.updatePlan.mockRejectedValue(new Error('write failed'))
    const user = userEvent.setup()
    render(<PaymentPlansPage />, { wrapper })
    await screen.findByText('Pro')
    await user.click(screen.getByRole('switch', { name: 'For Sale Pro' }))
    await waitFor(() => expect(paymentAPI.updatePlan).toHaveBeenCalledWith(1, { for_sale: false }))
    await waitFor(() => expect(showError).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'For Sale Pro' })).toHaveAttribute('aria-checked', 'true'))
  })

  it('shows the CNY charge preview and preserves the generated model catalog without submitting it as editable data', async () => {
    const catalog = { policy_version: 3, as_of: '2026-01-01', models: [], platforms: ['openai'], rate_min: 1, rate_max: 2 }
    paymentAPI.getPlans.mockResolvedValue({ data: [{ ...plan, model_catalog: catalog }] })
    paymentAPI.getConfig.mockResolvedValue({ data: { enabled: true, subscription_usd_to_cny_rate: 7.15, recharge_fee_rate: 2.5 } })
    groupsAPI.getAll.mockResolvedValue([{ id: 2, name: 'Pro group', platform: 'openai', rate_multiplier: 1.5, subscription_type: 'subscription' }])
    const user = userEvent.setup()
    render(<PaymentPlansPage />, { wrapper })
    expect((await screen.findByText('Pro group')).parentElement).toHaveTextContent('1.5x')
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    expect(await screen.findByText(/CNY channel charge preview: ¥71.50/)).toHaveTextContent('2.5% fee included: ¥73.29')
    expect(screen.getByRole('combobox', { name: 'Group' })).toHaveTextContent('Pro group — openai (1.5x)')
    expect(screen.queryByText(/Policy version 3/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(paymentAPI.updatePlan).toHaveBeenCalled())
    expect(paymentAPI.updatePlan.mock.calls[0][1]).not.toHaveProperty('model_catalog')
  })

  it('rejects a zero price before writing', async () => {
    const user = userEvent.setup()
    render(<PaymentPlansPage />, { wrapper })
    await screen.findByText('Pro')
    await user.click(screen.getByRole('button', { name: 'Create Plan' }))
    await chooseGroup(user)
    await user.type(screen.getByLabelText(/^Plan Name/), 'Invalid')
    await user.type(screen.getByLabelText(/^Plan Description/), 'Invalid')
    await user.clear(screen.getByLabelText(/^Price/))
    await user.type(screen.getByLabelText(/^Price/), '0')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByLabelText(/^Price/)).toBeInvalid()
    fireEvent.submit(document.getElementById('plan-form')!)
    expect(showError).toHaveBeenCalledWith('Price must be greater than 0')
    expect(paymentAPI.createPlan).not.toHaveBeenCalled()
  })

  it('keeps refresh and creation above the plan viewport and opens the editor outside it', async () => {
    const user = userEvent.setup()
    render(<PaymentPlansPage />, { wrapper })
    await screen.findByText('Pro')
    const toolbar = document.querySelector<HTMLElement>('[data-test="plans-toolbar"]')!
    const viewport = document.querySelector('[data-test="plans-data-scroll"]')!
    expect(toolbar).toHaveClass('workspace-fixed')
    expect(toolbar.parentElement).toHaveClass('workspace-page')
    expect(viewport).toHaveClass('workspace-table-viewport')
    expect(viewport.parentElement).toHaveClass('workspace-table-card')
    expect(toolbar.compareDocumentPosition(viewport) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await user.click(within(toolbar).getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(paymentAPI.getPlans).toHaveBeenCalledTimes(2))
    await user.click(within(toolbar).getByRole('button', { name: 'Create Plan' }))
    expect(viewport).not.toContainElement(screen.getByRole('dialog'))
    expect(paymentAPI.createPlan).not.toHaveBeenCalled()
  })

  it('uses the configured currency symbol and keeps legacy prices in USD', async () => {
    paymentAPI.getPlans.mockResolvedValue({ data: [{ ...plan, currency: 'CNY', price: 499, original_price: 599 }, { ...plan, id: 2, currency: '' }] })
    render(<PaymentPlansPage />, { wrapper })
    expect((await screen.findByText('¥499.00')).parentElement).toHaveTextContent('¥499.00CNY¥599.00')
    expect(screen.getByText('$10.00')).toBeVisible()
  })

  it.each([['day', 30, '30days'], ['days', 30, '30days'], ['week', 2, '2weeks'], ['weeks', 2, '2weeks'],
    ['month', 3, '3months'], ['months', 3, '3months'], ['', 30, '30days']])('shows a readable duration for %s', async (unit, amount, expected) => {
    paymentAPI.getPlans.mockResolvedValue({ data: [{ ...plan, validity_days: amount, validity_unit: unit }] })
    render(<PaymentPlansPage />, { wrapper })
    expect(await screen.findByText(expected)).toBeVisible()
  })

  it.each([7.15, 0])('uses the configured subscription rate and fee only for a positive rate (%s)', async rate => {
    paymentAPI.getConfig.mockResolvedValue({ data: { subscription_usd_to_cny_rate: rate, recharge_fee_rate: 2.5 } })
    const user = userEvent.setup()
    render(<PaymentPlansPage />, { wrapper })
    await screen.findByText('Pro')
    await user.click(screen.getByRole('button', { name: 'Create Plan' }))
    fireEvent.change(screen.getByLabelText(/^Price/), { target: { value: '9.99' } })
    if (rate) expect(screen.getByText(/CNY channel charge preview: ¥71.43/)).toHaveTextContent('2.5% fee included: ¥73.22')
    else expect(screen.queryByText(/channel charge preview/)).toBeNull()
    expect(paymentAPI.createPlan).not.toHaveBeenCalled()
  })

  it('allows composite subscription groups for payment plans', async () => {
    groupsAPI.getAll.mockResolvedValue([{ id: 10, name: 'Multi', platform: 'composite', rate_multiplier: 1.2, subscription_type: 'subscription' },
      { id: 11, name: 'Standard OpenAI', platform: 'openai', rate_multiplier: 1, subscription_type: 'standard' }])
    const user = userEvent.setup()
    render(<PaymentPlansPage />, { wrapper })
    await screen.findByText('Pro')
    await user.click(screen.getByRole('button', { name: 'Create Plan' }))
    await user.click(screen.getByRole('combobox', { name: 'Group' }))
    expect(screen.getByRole('option', { name: 'Multi — composite (1.2x)' })).toBeVisible()
    expect(screen.queryByText(/Standard OpenAI/)).toBeNull()
    expect(paymentAPI.createPlan).not.toHaveBeenCalled()
  })
})
