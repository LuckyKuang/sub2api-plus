import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LocaleButton } from './LocaleButton'

const mocks = vi.hoisted(() => ({ locale: 'zh', setLocale: vi.fn() }))
vi.mock('@/i18n', () => ({
  availableLocales: [{ code: 'en', name: 'English' }, { code: 'zh', name: '中文' }],
  getLocale: () => mocks.locale,
  setLocale: mocks.setLocale,
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const reload = vi.fn()

beforeEach(() => {
  mocks.locale = 'zh'; mocks.setLocale.mockReset().mockResolvedValue(undefined); reload.mockReset()
  vi.stubGlobal('location', { ...window.location, reload })
})

describe('LocaleButton', () => {
  it('switches through the shared menu without reloading and closes the panel', async () => {
    render(<LocaleButton />)
    fireEvent.click(screen.getByRole('combobox', { name: '中文' }))
    fireEvent.click(screen.getByRole('option', { name: /English/ }))
    expect(mocks.setLocale).toHaveBeenCalledExactlyOnceWith('en')
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'false'))
    expect(reload).not.toHaveBeenCalled()
  })

  it('does nothing when the current language is chosen again', () => {
    render(<LocaleButton />)
    fireEvent.click(screen.getByRole('combobox', { name: '中文' }))
    fireEvent.click(screen.getByRole('option', { name: /中文/ }))
    expect(mocks.setLocale).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })
})
