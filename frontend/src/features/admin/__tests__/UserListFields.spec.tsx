import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AttributeDialog, QuotaCell, formatAttribute } from '../UserListFields'
import { renderUser } from '@/features/user/__tests__/helpers'
import { useAppStore } from '@/stores/app'
import type { AdminUser, UserAttributeDefinition } from '@/types'

const mocks = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), remove: vi.fn(), quotas: vi.fn() }))
vi.mock('@/api/admin/userAttributes', () => ({ default: { createDefinition: mocks.create, updateDefinition: mocks.update, deleteDefinition: mocks.remove } }))
vi.mock('@/api/admin/users', () => ({ default: { getPlatformQuotas: mocks.quotas } }))

const textAttribute = { id: 1, key: 'team', name: 'Team', type: 'text', enabled: true, required: false } as UserAttributeDefinition
const selectAttribute = { id: 2, key: 'tier', name: 'Tier', type: 'select', enabled: true, required: false, options: [{ value: 'pro', label: 'Professional' }] } as UserAttributeDefinition

beforeEach(() => {
  vi.clearAllMocks()
  mocks.create.mockResolvedValue(textAttribute)
  mocks.update.mockResolvedValue(textAttribute)
  mocks.remove.mockResolvedValue(undefined)
  mocks.quotas.mockResolvedValue({ platform_quotas: [] })
  useAppStore.getState().clearAllToasts()
})

async function renderDialog(definitions: UserAttributeDefinition[] = [textAttribute], error: Error | null = null) {
  const onChange = vi.fn()
  const view = await renderUser(<AttributeDialog definitions={definitions} error={error} onClose={vi.fn()} onChange={onChange} />)
  return { ...view, onChange }
}

describe('user attribute formatting', () => {
  it('formats empty, plain, selected and multi-selected values and preserves corrupt JSON', () => {
    expect(formatAttribute(textAttribute, '')).toBe('-')
    expect(formatAttribute(textAttribute, 'platform')).toBe('platform')
    expect(formatAttribute(selectAttribute, 'pro')).toBe('Professional')
    expect(formatAttribute(selectAttribute, 'unknown')).toBe('unknown')
    expect(formatAttribute({ ...selectAttribute, type: 'multi_select' }, '["pro","other"]')).toBe('Professional, other')
    expect(formatAttribute({ ...selectAttribute, type: 'multi_select' }, '{broken')).toBe('{broken')
    expect(formatAttribute({ ...selectAttribute, type: 'multi_select' }, '"not-an-array"')).toBe('"not-an-array"')
  })
})

describe('AttributeDialog requirements', () => {
  it('lists definitions, exposes load errors and creates a text attribute', async () => {
    const u = userEvent.setup()
    const { onChange } = await renderDialog()
    expect(screen.getByText('Team · Text')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Add Attribute' }))
    const dialog = screen.getByRole('dialog')
    await u.type(within(dialog).getByRole('textbox', { name: /Attribute Key/ }), 'department')
    await u.type(within(dialog).getByRole('textbox', { name: /Display Name/ }), 'Department')
    await u.type(within(dialog).getByRole('textbox', { name: 'Description' }), 'Organization department')
    await u.click(within(dialog).getByLabelText('Required'))
    await u.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      key: 'department', name: 'Department', type: 'text', description: 'Organization department', required: true, enabled: true, options: [],
    })))
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('requires at least one option for select types and sends edited options', async () => {
    const u = userEvent.setup()
    const { onChange } = await renderDialog([selectAttribute])
    await u.click(screen.getByRole('button', { name: 'Edit' }))
    const dialog = screen.getByRole('dialog')
    await u.click(within(dialog).getByRole('button', { name: 'Select' }))
    await u.click(screen.getByRole('button', { name: 'Multi-Select' }))
    await u.click(within(dialog).getByRole('button', { name: 'Add Option' }))
    const optionValue = within(dialog).getAllByRole('textbox', { name: /Option Value/ })[1]
    const option = optionValue.closest('.flex') as HTMLElement
    fireEvent.change(optionValue, { target: { value: 'enterprise' } })
    fireEvent.change(within(option).getByRole('textbox', { name: /Display Text/ }), { target: { value: 'Enterprise' } })
    await u.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(2, expect.objectContaining({
      type: 'multi_select', options: [{ value: 'pro', label: 'Professional' }, { value: 'enterprise', label: 'Enterprise' }],
    })))
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('blocks saving a select attribute without options', async () => {
    const u = userEvent.setup()
    await renderDialog([{ ...selectAttribute, options: [] }])
    await u.click(screen.getByRole('button', { name: 'Edit' }))
    const save = within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('deletes only after confirmation and reports failed writes', async () => {
    const u = userEvent.setup()
    const { onChange } = await renderDialog()
    await u.click(screen.getByRole('button', { name: 'Delete' }))
    const confirmation = await screen.findByRole('dialog', { name: 'Delete Attribute' })
    expect(mocks.remove).not.toHaveBeenCalled()
    await u.click(within(confirmation).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith(1))
    expect(onChange).toHaveBeenCalledTimes(1)

    mocks.create.mockRejectedValue(new Error('create denied'))
    const toast = vi.spyOn(useAppStore.getState(), 'showToast')
    await u.click(screen.getByRole('button', { name: 'Add Attribute' }))
    const dialog = screen.getByRole('dialog')
    await u.type(within(dialog).getByRole('textbox', { name: /Attribute Key/ }), 'new')
    await u.type(within(dialog).getByRole('textbox', { name: /Display Name/ }), 'New')
    await u.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('error', 'create denied'))
    expect(dialog).toBeInTheDocument()
  })

  it('shows load failures without presenting them as an empty successful list', async () => {
    await renderDialog([], new Error('offline'))
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load attributes')
    expect(screen.queryByText('No custom attributes')).not.toBeInTheDocument()
  })
})

describe('QuotaCell', () => {
  it('renders an em dash for absent quotas and platform periods only when limits exist', async () => {
    const user = { id: 7 } as AdminUser
    const first = await renderUser(<QuotaCell user={user} />)
    expect(await screen.findByText('—')).toBeInTheDocument()
    first.unmount()
    mocks.quotas.mockResolvedValue({ platform_quotas: [{ platform: 'openai', daily_limit_usd: 10, daily_usage_usd: 2, weekly_limit_usd: null, monthly_limit_usd: 5, monthly_usage_usd: 1 }] })
    await renderUser(<QuotaCell user={user} />)
    expect(await screen.findByText(/OpenAI/)).toBeInTheDocument()
    expect(screen.getByText('$2.00/$10.00')).toBeInTheDocument()
    expect(screen.getByText('$1.00/$5.00')).toBeInTheDocument()
    expect(screen.queryByText(/\/\$0.00/)).not.toBeInTheDocument()
  })
})
