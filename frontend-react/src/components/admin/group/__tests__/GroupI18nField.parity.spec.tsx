import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { GroupI18nField } from '../GroupI18nField'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) => values && Object.keys(values).length ? `${key}:${JSON.stringify(values)}` : key,
  }),
}))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
const trigger = () => document.querySelector('.select-trigger')!
const selectedLabel = () => trigger().querySelector('.select-value')!.textContent
const openMenu = async () => {
  await click(trigger())
  return screen.getByRole('listbox')
}
const chooseLocale = async (code: '' | 'en' | 'zh') => {
  await click(trigger())
  const options = await screen.findAllByRole('option')
  const index = code === '' ? 0 : code === 'en' ? 1 : 2
  await click(options[index]!)
}

describe('GroupI18nField parity', () => {
  it('renders the label and switcher on one row above a single input', () => {
    render(<GroupI18nField label="Name" value="标准" i18n={{ en: { name: 'Standard' } }} field="name" onChange={vi.fn()} onI18nChange={vi.fn()} />)
    const label = screen.getByText('Name')
    const row = label.parentElement!
    expect(row.contains(trigger())).toBe(true)
    expect(row.contains(document.querySelector('input')!)).toBe(false)
    expect(document.querySelectorAll('input')).toHaveLength(1)
  })

  it('starts on default content and returns to default content from a language version', async () => {
    render(<GroupI18nField label="Name" value="标准" i18n={{ en: { name: 'Standard' } }} field="name" onChange={vi.fn()} onI18nChange={vi.fn()} />)
    const input = document.querySelector('input')!
    expect(input.value).toBe('标准')
    expect(selectedLabel()).toBe('admin.groups.i18nField.default')

    await chooseLocale('en')
    expect(document.querySelector('.select-trigger')!.getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelectorAll('input')).toHaveLength(1)
    expect(input.value).toBe('Standard')
    expect(selectedLabel()).toBe('admin.groups.i18nField.edit:{"language":"English"}')

    await chooseLocale('zh')
    expect(input.value).toBe('')
    await chooseLocale('')
    expect(input.value).toBe('标准')
    expect(selectedLabel()).toBe('admin.groups.i18nField.default')
  })

  it('lists the default content and an add or edit entry per interface language', async () => {
    render(<GroupI18nField label="Name" value="标准" i18n={{ en: { name: 'Standard' }, zh: { description: '仅描述' } }} field="name" onChange={vi.fn()} onI18nChange={vi.fn()} />)
    await click(trigger())
    expect(Array.from(document.querySelectorAll('[role="option"]')).map(option => option.querySelector('.select-option-label')?.textContent)).toEqual([
      'admin.groups.i18nField.default',
      'admin.groups.i18nField.edit:{"language":"English"}',
      'admin.groups.i18nField.add:{"language":"中文"}',
    ])
  })

  it('starts a new language version empty and keeps the other field of that language', async () => {
    const onI18nChange = vi.fn()
    render(<GroupI18nField label="Name" value="标准" i18n={{ en: { description: 'Pro + Max pool' } }} field="name" onChange={vi.fn()} onI18nChange={onI18nChange} />)
    await chooseLocale('en')
    const input = document.querySelector('input')!
    expect(input.value).toBe('')
    expect(input.getAttribute('placeholder')).toBe('admin.groups.i18nField.placeholder:{"language":"English"}')
    await change(input, 'Standard')
    expect(onI18nChange).toHaveBeenLastCalledWith({ en: { name: 'Standard', description: 'Pro + Max pool' } })
  })

  it('marks the version being edited in the menu and requires only the default content', async () => {
    const view = render(<GroupI18nField label="Name" value="" i18n={{}} field="name" required placeholder="Enter name" data-tour="group-form-name" onChange={vi.fn()} onI18nChange={vi.fn()} />)
    const input = document.querySelector('input')!
    expect(input).toBeRequired()
    expect(input.getAttribute('placeholder')).toBe('Enter name')
    expect(input.getAttribute('data-tour')).toBe('group-form-name')
    await chooseLocale('en')
    expect(document.querySelector('input')).not.toBeRequired()
    view.rerender(<GroupI18nField label="Name" value="标准" i18n={{}} field="name" onChange={vi.fn()} onI18nChange={vi.fn()} />)
    await chooseLocale('zh')
    await click(trigger())
    expect((await screen.findByRole('option', { selected: true })).textContent).toContain('admin.groups.i18nField.add:{"language":"中文"}')
  })

  it('uses one shared language menu without an extra search field', async () => {
    render(<GroupI18nField label="Name" value="标准" i18n={{}} field="name" onChange={vi.fn()} onI18nChange={vi.fn()} />)
    expect(document.querySelectorAll('select')).toHaveLength(0)
    expect(document.querySelectorAll('.select-trigger')).toHaveLength(1)
    const panel = await openMenu()
    expect(screen.getAllByRole('option')).toHaveLength(3)
    expect(panel.querySelector('input')).toBeNull()
  })
})
