import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FrontendSwitcher } from '../FrontendSwitcher'

const api = vi.hoisted(() => ({
  getFrontendSelection: vi.fn(),
  setFrontendPreference: vi.fn(),
  setFrontendDefault: vi.fn(),
}))
const i18n = vi.hoisted(() => ({ t: (key: string) => key }))
vi.mock('@/api/admin/system', () => api)
vi.mock('react-i18next', () => ({ useTranslation: () => i18n }))
vi.mock('../overlay', () => ({
  ConfirmDialog: ({ open, onConfirm, onClose, title }: { open: boolean; onConfirm: () => void; onClose: () => void; title: string }) =>
    open ? <div role="dialog" aria-label={title}><button type="button" onClick={onConfirm}>confirm</button><button type="button" onClick={onClose}>cancel</button></div> : null,
}))

const selection = {
  default_frontend: 'vue' as const,
  override_frontend: '' as const,
  effective_frontend: 'vue' as const,
  available_frontends: ['vue', 'react'] as const,
}

const originalLocation = window.location
let reload: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.clearAllMocks()
  reload = vi.fn()
  Object.defineProperty(window, 'location', { configurable: true, value: { ...originalLocation, reload } })
  api.getFrontendSelection.mockResolvedValue(selection)
  api.setFrontendPreference.mockResolvedValue({ ...selection, override_frontend: 'react', effective_frontend: 'react' })
  api.setFrontendDefault.mockResolvedValue({ ...selection, default_frontend: 'react', override_frontend: 'vue', effective_frontend: 'vue' })
})

afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
})

describe('FrontendSwitcher', () => {
  it('loads selection and reloads after a personal override is confirmed', async () => {
    render(<FrontendSwitcher />)
    expect(await screen.findByText('version.frontend.title')).toBeInTheDocument()
    const personal = screen.getByRole('group', { name: 'version.frontend.personal' })
    fireEvent.click(within(personal).getByRole('button', { name: 'version.frontend.react' }))
    expect(screen.getByRole('dialog', { name: 'version.frontend.switchConfirmTitle' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))
    await waitFor(() => expect(api.setFrontendPreference).toHaveBeenCalledWith('react'))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('confirms global default changes without reloading an overridden browser', async () => {
    render(<FrontendSwitcher />)
    const global = await screen.findByRole('group', { name: 'version.frontend.globalDefault' })
    fireEvent.click(within(global).getByRole('button', { name: 'version.frontend.react' }))
    expect(screen.getByRole('dialog', { name: 'version.frontend.globalConfirmTitle' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))
    await waitFor(() => expect(api.setFrontendDefault).toHaveBeenCalledWith('react'))
    expect(reload).not.toHaveBeenCalled()
  })

  it('keeps the current page and surfaces save failures', async () => {
    api.setFrontendPreference.mockRejectedValueOnce(new Error('save failed'))
    render(<FrontendSwitcher />)
    const personal = await screen.findByRole('group', { name: 'version.frontend.personal' })
    fireEvent.click(within(personal).getByRole('button', { name: 'version.frontend.react' }))
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('save failed')
    expect(reload).not.toHaveBeenCalled()
  })

  it('clears a personal override and reloads when the effective frontend changes', async () => {
    api.getFrontendSelection.mockResolvedValueOnce({ ...selection, override_frontend: 'react', effective_frontend: 'react' })
    api.setFrontendPreference.mockResolvedValueOnce(selection)
    render(<FrontendSwitcher />)
    const personal = await screen.findByRole('group', { name: 'version.frontend.personal' })
    fireEvent.click(within(personal).getByRole('button', { name: 'version.frontend.followDefault' }))
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))
    await waitFor(() => expect(api.setFrontendPreference).toHaveBeenCalledWith('default'))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('does not reload when clearing an override leaves the effective frontend unchanged', async () => {
    api.getFrontendSelection.mockResolvedValueOnce({ ...selection, default_frontend: 'react', override_frontend: 'react', effective_frontend: 'react' })
    api.setFrontendPreference.mockResolvedValueOnce({ ...selection, default_frontend: 'react', effective_frontend: 'react' })
    render(<FrontendSwitcher />)
    const personal = await screen.findByRole('group', { name: 'version.frontend.personal' })
    fireEvent.click(within(personal).getByRole('button', { name: 'version.frontend.followDefault' }))
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))
    await waitFor(() => expect(api.setFrontendPreference).toHaveBeenCalledWith('default'))
    expect(reload).not.toHaveBeenCalled()
  })

  it('reloads after a global default change only when it changes the effective frontend', async () => {
    api.setFrontendDefault.mockResolvedValueOnce({ ...selection, default_frontend: 'react', effective_frontend: 'react' })
    render(<FrontendSwitcher />)
    const global = await screen.findByRole('group', { name: 'version.frontend.globalDefault' })
    fireEvent.click(within(global).getByRole('button', { name: 'version.frontend.react' }))
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))
    await waitFor(() => expect(api.setFrontendDefault).toHaveBeenCalledWith('react'))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('does not write or reload when the selected option is already active', async () => {
    render(<FrontendSwitcher />)
    const personal = await screen.findByRole('group', { name: 'version.frontend.personal' })
    const global = screen.getByRole('group', { name: 'version.frontend.globalDefault' })
    fireEvent.click(within(personal).getByRole('button', { name: 'version.frontend.followDefault' }))
    fireEvent.click(within(global).getByRole('button', { name: 'version.frontend.vue' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(api.setFrontendPreference).not.toHaveBeenCalled()
    expect(api.setFrontendDefault).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })

  it('surfaces selection load failures without exposing controls', async () => {
    api.getFrontendSelection.mockRejectedValueOnce(new Error('load failed'))
    render(<FrontendSwitcher />)
    expect(await screen.findByRole('alert')).toHaveTextContent('load failed')
    expect(screen.queryByRole('group')).not.toBeInTheDocument()
  })
})
