import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TotpDisableDialog from '../profile/TotpDisableDialog'
import UserAttributeForm from '../UserAttributeForm'
import { renderWithLocale } from '@/features/auth/__tests__/helpers'

const totp = vi.hoisted(() => ({ method: vi.fn(), send: vi.fn(), disable: vi.fn() }))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))
const attributes = vi.hoisted(() => ({ list: vi.fn(), values: vi.fn() }))
vi.mock('@/api', () => ({ totpAPI: { getVerificationMethod: totp.method, sendVerifyCode: totp.send, disable: totp.disable } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: object) => unknown) => selector(notices), { getState: () => notices, subscribe: () => () => {} }) }))
vi.mock('@/api/admin', () => ({ adminAPI: { userAttributes: { listEnabledDefinitions: attributes.list, getUserAttributeValues: attributes.values } } }))

beforeEach(() => {
  vi.clearAllMocks()
  totp.method.mockResolvedValue({ method: 'password' })
  totp.send.mockResolvedValue(undefined)
  totp.disable.mockResolvedValue(undefined)
  attributes.list.mockResolvedValue([])
  attributes.values.mockResolvedValue([])
})

afterEach(() => { vi.useRealTimers() })

describe('TotpDisableDialog', () => {
  it('loads the password method and disables only after a password is provided', async () => {
    const success = vi.fn()
    const u = userEvent.setup()
    await renderWithLocale(<TotpDisableDialog onSuccess={success} />)
    await waitFor(() => expect(totp.method).toHaveBeenCalled())
    const submit = await screen.findByRole('button', { name: 'Confirm Disable' })
    expect(submit).toBeDisabled()
    await u.type(screen.getByLabelText('Current Password'), 'secret-123')
    expect(submit).toBeEnabled()
    await u.click(submit)
    await waitFor(() => expect(totp.disable).toHaveBeenCalledWith({ password: 'secret-123' }))
    expect(success).toHaveBeenCalledTimes(1)
  })

  it('sends an email code once, enforces cooldown and submits the six-digit code', async () => {
    totp.method.mockResolvedValue({ method: 'email' })
    await renderWithLocale(<TotpDisableDialog />)
    const send = await screen.findByRole('button', { name: 'Send Code' })
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    await act(async () => { fireEvent.click(send) })
    expect(totp.send).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: '60s' })).toBeDisabled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(screen.getByRole('button', { name: '59s' })).toBeDisabled()
    fireEvent.change(screen.getByPlaceholderText('Enter 6-digit code'), { target: { value: '123456' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Confirm Disable' })) })
    expect(totp.disable).toHaveBeenCalledWith({ email_code: '123456' })
    vi.useRealTimers()
  })

  it('closes when the verification method cannot load', async () => {
    totp.method.mockRejectedValue(new Error('method offline'))
    const close = vi.fn()
    await renderWithLocale(<TotpDisableDialog onClose={close} />)
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1))
    expect(notices.showError).toHaveBeenCalledWith('method offline')
  })

  it('reports send and disable failures without emitting success', async () => {
    totp.method.mockResolvedValue({ method: 'email' })
    totp.send.mockRejectedValue(new Error('send offline'))
    totp.disable.mockRejectedValue(new Error('disable offline'))
    const success = vi.fn()
    const u = userEvent.setup()
    await renderWithLocale(<TotpDisableDialog onSuccess={success} />)
    await u.click(await screen.findByRole('button', { name: 'Send Code' }))
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('send offline'))
    fireEvent.change(screen.getByPlaceholderText('Enter 6-digit code'), { target: { value: '123456' } })
    await u.click(screen.getByRole('button', { name: 'Confirm Disable' }))
    await waitFor(() => expect(notices.showError).toHaveBeenCalledWith('disable offline'))
    expect(success).not.toHaveBeenCalled()
  })
})

describe('UserAttributeForm', () => {
  const definitions = [
    { id: 1, key: 'text', name: 'Text', type: 'text', required: true, description: 'Plain text' },
    { id: 2, key: 'number', name: 'Number', type: 'number', validation: { min: 1, max: 10 } },
    { id: 3, key: 'date', name: 'Date', type: 'date' },
    { id: 4, key: 'notes', name: 'Notes', type: 'textarea' },
    { id: 5, key: 'tier', name: 'Tier', type: 'select', options: [{ value: 'pro', label: 'Professional' }] },
    { id: 6, key: 'tags', name: 'Tags', type: 'multi_select', options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }] },
  ]

  it('loads enabled definitions and existing user values', async () => {
    attributes.list.mockResolvedValue(definitions)
    attributes.values.mockResolvedValue([{ attribute_id: 1, value: 'loaded' }])
    const update = vi.fn()
    await renderWithLocale(<UserAttributeForm userId={7} modelValue={{}} onUpdateModelValue={update} />)
    expect(await screen.findByDisplayValue('loaded')).toBeInTheDocument()
    expect(update).toHaveBeenCalledWith({ 1: 'loaded' })
    expect(screen.getByText('Plain text')).toBeInTheDocument()
  })

  it('emits text, number, textarea, date and select changes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 5, 10, 12))
    attributes.list.mockResolvedValue(definitions)
    const update = vi.fn()
    const u = userEvent.setup()
    await renderWithLocale(<UserAttributeForm modelValue={{}} onUpdateModelValue={update} />)
    const text = (await screen.findAllByRole('textbox'))[0]
    fireEvent.change(text, { target: { value: 'hello' } })
    fireEvent.input(text)
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ 1: 'hello' }))
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '5' } })
    fireEvent.input(screen.getByRole('spinbutton'))
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ 2: 5 }))
    fireEvent.change(document.querySelector('textarea')!, { target: { value: 'note' } })
    fireEvent.input(document.querySelector('textarea')!)
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ 4: 'note' }))
    await u.click(screen.getByRole('button', { name: 'Date' }))
    await u.click(screen.getByRole('gridcell', { name: /June 12, 2026/ }))
    await u.click(screen.getByRole('button', { name: 'Apply' }))
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ 3: '2026-06-12' }))
    await u.click(screen.getByRole('combobox'))
    await u.click(screen.getByRole('option', { name: 'Professional' }))
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ 5: 'pro' }))
  })

  it('toggles multi-select values and tolerates corrupt stored JSON', async () => {
    attributes.list.mockResolvedValue([definitions[5]])
    const update = vi.fn()
    const u = userEvent.setup()
    await renderWithLocale(<UserAttributeForm modelValue={{ 6: '{broken' }} onUpdateModelValue={update} />)
    await u.click(await screen.findByRole('checkbox', { name: 'Alpha' }))
    expect(update).toHaveBeenLastCalledWith({ 6: '["a"]' })
    await u.click(screen.getByRole('checkbox', { name: 'Beta' }))
    expect(update).toHaveBeenLastCalledWith({ 6: '["a","b"]' })
    await u.click(screen.getByRole('checkbox', { name: 'Alpha' }))
    expect(update).toHaveBeenLastCalledWith({ 6: '["b"]' })
  })

  it('resets values when the user is removed and ignores absent user loads', async () => {
    attributes.list.mockResolvedValue([definitions[0]])
    attributes.values.mockResolvedValue([{ attribute_id: 1, value: 'before' }])
    const update = vi.fn()
    const view = await renderWithLocale(<UserAttributeForm userId={7} modelValue={{ 1: 'before' }} onUpdateModelValue={update} />)
    await screen.findByDisplayValue('before')
    view.rerender(<UserAttributeForm modelValue={{ 1: 'before' }} onUpdateModelValue={update} />)
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''))
    expect(attributes.values).toHaveBeenCalledTimes(1)
  })

  it('renders no form when definitions fail to load', async () => {
    attributes.list.mockRejectedValue(new Error('offline'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { container } = await renderWithLocale(<UserAttributeForm modelValue={{}} onUpdateModelValue={vi.fn()} />)
    await waitFor(() => expect(error).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })
})
