import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import FilterMultiSelect from '../FilterMultiSelect'
import { renderUser } from '@/features/user/__tests__/helpers'

const options = [{ value: 'openai', label: 'OpenAI', count: 2 }, { value: 'gemini', label: 'Gemini', count: 3 }]

describe('FilterMultiSelect checkbox dropdown', () => {
  it('keeps the same dropdown open while adding, removing and clearing choices', async () => {
    const u = userEvent.setup()
    const onChange = vi.fn()
    function Harness() {
      const [value, setValue] = useState<string[]>([])
      return <FilterMultiSelect label="Platforms" allLabel="All platforms" options={options} value={value} onChange={next => { onChange(next); setValue(next) }} />
    }
    await renderUser(<Harness />)
    expect(view.container.querySelector('select')).not.toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Platforms' }))
    const popup = screen.getByRole('listbox')
    const openai = screen.getByRole('option', { name: /OpenAI/ })
    const gemini = screen.getByRole('option', { name: /Gemini/ })
    expect(openai.querySelector('.checkbox')).not.toBeNull()
    expect(openai.querySelector('small')).toHaveTextContent('2')
    await u.click(openai)
    expect(onChange).toHaveBeenLastCalledWith(['openai'])
    view.rerender(<FilterMultiSelect label="Platforms" allLabel="All platforms" options={options} value={['openai']} onChange={onChange} />)
    expect(screen.getByRole('option', { name: /OpenAI/ })).toHaveAttribute('aria-selected', 'true')
    await u.click(gemini)
    expect(onChange).toHaveBeenLastCalledWith(['openai', 'gemini'])
    await u.click(openai)
    expect(onChange).toHaveBeenLastCalledWith(['gemini'])
    await u.click(screen.getByRole('button', { name: 'All platforms' }))
    expect(onChange).toHaveBeenLastCalledWith([])
    expect(screen.getByRole('listbox')).toBe(popup)
    expect(screen.getByRole('button', { name: 'Platforms' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('option', { name: /OpenAI/ })).toHaveAttribute('aria-selected', 'false')
  })

  it('closes on Escape and outside clicks without changing selected values', async () => {
    const u = userEvent.setup()
    const onChange = vi.fn()
    await renderUser(<FilterMultiSelect label="Platforms" allLabel="All platforms" options={options} value={['openai']} onChange={onChange} />)
    await u.click(screen.getByRole('button', { name: 'Platforms' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'Platforms' })).toHaveAttribute('aria-expanded', 'false')
    await u.click(screen.getByRole('button', { name: 'Platforms' }))
    fireEvent.mouseDown(document.body)
    expect(screen.getByRole('button', { name: 'Platforms' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
  })
})
