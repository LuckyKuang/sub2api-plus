import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import UserAttributesConfigModal from '../UserAttributesConfigModal'

const { userAttributes, showError, showSuccess } = vi.hoisted(() => ({
  userAttributes: { listDefinitions: vi.fn(), createDefinition: vi.fn(), updateDefinition: vi.fn(), deleteDefinition: vi.fn() },
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))
vi.mock('@/api/admin', () => ({ adminAPI: { userAttributes } }))
vi.mock('@/stores/app', () => {
  const state = { showError, showSuccess }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('i18next', () => ({
  default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn() },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const attribute = {
  id: 9, key: 'team', name: 'Team', type: 'multi_select' as const,
  description: 'Department', placeholder: 'Choose', required: true, enabled: false,
  options: [{ value: 'ops', label: 'Operations' }],
}

async function openModal() {
  const view = render(<UserAttributesConfigModal show={false} />)
  view.rerender(<UserAttributesConfigModal show />)
  await waitFor(() => expect(userAttributes.listDefinitions).toHaveBeenCalled())
  await act(async () => { await Promise.resolve() })
  return view
}

function formInputs() {
  return Array.from(document.querySelector<HTMLFormElement>('#attribute-form')!.querySelectorAll('input'))
}

describe('UserAttributesConfigModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    userAttributes.listDefinitions.mockResolvedValue([])
  })

  it('validates required fields and creates a select attribute before reloading', async () => {
    userAttributes.createDefinition.mockResolvedValue(attribute)
    userAttributes.listDefinitions.mockResolvedValueOnce([]).mockResolvedValueOnce([attribute])
    await openModal()
    fireEvent.click(screen.getByRole('button', { name: /admin.users.attributes.addAttribute/ }))
    fireEvent.submit(document.querySelector('#attribute-form')!)
    expect(showError).toHaveBeenLastCalledWith('admin.users.attributes.keyRequired')
    fireEvent.change(formInputs()[0]!, { target: { value: 'team' } })
    fireEvent.submit(document.querySelector('#attribute-form')!)
    expect(showError).toHaveBeenLastCalledWith('admin.users.attributes.nameRequired')
    fireEvent.change(formInputs()[1]!, { target: { value: ' Team ' } })
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: 'admin.users.attributes.types.multi_select' }))
    fireEvent.submit(document.querySelector('#attribute-form')!)
    expect(showError).toHaveBeenLastCalledWith('admin.users.attributes.optionsRequired')
    fireEvent.click(screen.getByRole('button', { name: /admin.users.attributes.addOption/ }))
    const optionInputs = Array.from(document.querySelectorAll<HTMLInputElement>('.space-y-2 input'))
    fireEvent.change(optionInputs[0]!, { target: { value: 'ops' } })
    fireEvent.change(optionInputs[1]!, { target: { value: 'Operations' } })
    fireEvent.change(formInputs()[4]!, { target: { value: '' } })
    fireEvent.submit(document.querySelector('#attribute-form')!)
    await waitFor(() => expect(userAttributes.createDefinition).toHaveBeenCalledWith(expect.objectContaining({
      key: 'team', name: ' Team ', type: 'multi_select', options: [{ value: 'ops', label: 'Operations' }],
      description: undefined, placeholder: undefined,
    })))
    expect(userAttributes.updateDefinition).not.toHaveBeenCalled()
    expect(showSuccess).toHaveBeenCalledWith('admin.users.attributes.created')
    await waitFor(() => expect(userAttributes.listDefinitions).toHaveBeenCalledTimes(2))
    expect(document.querySelector('#attribute-form')).toBeNull()
    expect(screen.getByText('Department')).toBeInTheDocument()
  })

  it('keeps an edit draft on failure and updates an immutable key on retry', async () => {
    userAttributes.listDefinitions.mockResolvedValue([attribute])
    userAttributes.updateDefinition.mockRejectedValueOnce({ response: { data: { detail: 'conflict' } } }).mockResolvedValueOnce(attribute)
    await openModal()
    fireEvent.click(screen.getByTitle('common.edit'))
    expect(formInputs()[0]).toBeDisabled()
    fireEvent.change(formInputs()[1]!, { target: { value: 'Platform Team' } })
    const optionInputs = Array.from(document.querySelectorAll<HTMLInputElement>('.space-y-2 input'))
    fireEvent.change(optionInputs[0]!, { target: { value: 'support' } })
    fireEvent.change(optionInputs[1]!, { target: { value: 'Support' } })
    fireEvent.submit(document.querySelector('#attribute-form')!)
    await waitFor(() => expect(showError).toHaveBeenCalledWith('conflict'))
    expect(document.querySelector('#attribute-form')).not.toBeNull()
    expect(userAttributes.listDefinitions).toHaveBeenCalledTimes(1)
    expect(formInputs()[1]).toHaveValue('Platform Team')

    fireEvent.submit(document.querySelector('#attribute-form')!)
    await waitFor(() => expect(userAttributes.updateDefinition).toHaveBeenLastCalledWith(9, expect.objectContaining({
      key: 'team', name: 'Platform Team', options: [{ value: 'support', label: 'Support' }],
    })))
    expect(showSuccess).toHaveBeenCalledWith('admin.users.attributes.updated')
    await waitFor(() => expect(userAttributes.listDefinitions).toHaveBeenCalledTimes(2))
    expect(attribute.options).toEqual([{ value: 'ops', label: 'Operations' }])
  })

  it('does not delete on cancellation and preserves the confirmation after a delete failure', async () => {
    userAttributes.listDefinitions.mockResolvedValue([attribute])
    userAttributes.deleteDefinition.mockRejectedValueOnce(new Error('denied')).mockResolvedValueOnce(undefined)
    await openModal()
    const confirmDialog = () => screen.getByRole('heading', { name: 'admin.users.attributes.deleteAttribute' }).closest('[role="dialog"]') as HTMLElement
    fireEvent.click(screen.getByTitle('common.delete'))
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'common.cancel' }))
    expect(userAttributes.deleteDefinition).not.toHaveBeenCalled()
    expect(screen.queryByRole('heading', { name: 'admin.users.attributes.deleteAttribute' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByTitle('common.delete'))
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(showError).toHaveBeenCalledWith('admin.users.attributes.failedToDelete'))
    expect(within(confirmDialog()).getByRole('button', { name: 'common.delete' })).toBeInTheDocument()
    expect(userAttributes.listDefinitions).toHaveBeenCalledTimes(1)

    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'common.delete' }))
    await waitFor(() => expect(userAttributes.deleteDefinition).toHaveBeenCalledTimes(2))
    expect(userAttributes.deleteDefinition).toHaveBeenLastCalledWith(9)
    expect(showSuccess).toHaveBeenCalledWith('admin.users.attributes.deleted')
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'admin.users.attributes.deleteAttribute' })).not.toBeInTheDocument())
  })

  it('reports a load failure without leaving the loading state stuck', async () => {
    userAttributes.listDefinitions.mockRejectedValueOnce({ response: { data: { detail: 'forbidden' } } })
    await openModal()
    expect(showError).toHaveBeenCalledWith('forbidden')
    expect(document.querySelector('.animate-spin')).toBeNull()
    expect(screen.getByText('admin.users.attributes.noAttributes')).toBeInTheDocument()
    expect(userAttributes.createDefinition).not.toHaveBeenCalled()
  })
})
