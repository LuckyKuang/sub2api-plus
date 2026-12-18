import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import IdentityRuntimeField from '../IdentityRuntimeField'

const { changeLanguage } = vi.hoisted(() => ({ changeLanguage: vi.fn() }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', changeLanguage } })
}))
beforeEach(() => changeLanguage.mockClear())

describe('identity language and timezone selection', () => {
  it.each([
    ['X-Client-Timezone', 'Europe/Amsterdam'],
    ['X-Client-Language', 'zh-CN'],
    ['timezone', 'Asia/Shanghai']
  ])('selects %s inside the searchable dropdown', async (name, value) => {
    const update = vi.fn()
    render(<IdentityRuntimeField name={name} modelValue="" fallback="UTC" onUpdateModelValue={update} />)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('combobox', { name }))
    fireEvent.change(screen.getByRole('textbox', { name: 'common.searchPlaceholder' }), { target: { value } })
    fireEvent.click(screen.getByRole('option', { name: new RegExp(value) }))
    expect(update).toHaveBeenCalledExactlyOnceWith(value)
  })

  it('preserves a saved language outside the common choices and supports inheritance', () => {
    const update = vi.fn()
    render(<IdentityRuntimeField name="X-Client-Language" modelValue="fr-CA" fallback="en-US" onUpdateModelValue={update} />)
    expect(screen.getByRole('combobox', { name: 'X-Client-Language' })).toHaveTextContent('fr-CA')
    expect(update).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('combobox', { name: 'X-Client-Language' }))
    fireEvent.click(screen.getAllByRole('option')[0]!)
    expect(update).toHaveBeenCalledExactlyOnceWith('')
  })
})
