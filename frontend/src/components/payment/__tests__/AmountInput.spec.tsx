import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AmountInput } from '../AmountInput'

// Requirement: quick amounts honor inclusive provider bounds; custom input accepts at most two
// decimals and only positive values; bonus and discount quotes use the selected tier.
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: { amount?: string }) => params?.amount ? `${key}:${params.amount}` : key }) }))

describe('AmountInput input boundaries', () => {
  it('filters quick amounts inclusively and selects the exact numeric amount', () => {
    const change = vi.fn()
    render(<AmountInput value={null} onChange={change} min={20} max={100} />)
    expect(screen.queryByTestId('quick-amount-10')).not.toBeInTheDocument()
    expect(screen.getByTestId('quick-amount-20')).toBeInTheDocument()
    expect(screen.getByTestId('quick-amount-100')).toBeInTheDocument()
    expect(screen.queryByTestId('quick-amount-200')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('quick-amount-20'))
    expect(change).toHaveBeenCalledExactlyOnceWith(20)
    expect(screen.getByRole('textbox')).toHaveValue('20')
  })

  it('accepts two decimal places, clears on empty and rejects malformed or non-positive values', () => {
    const change = vi.fn()
    render(<AmountInput value={null} onChange={change} />)
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: '12.34' } })
    expect(change).toHaveBeenLastCalledWith(12.34)
    fireEvent.change(input, { target: { value: '12.345' } })
    expect(change).toHaveBeenCalledTimes(1)
    expect(input).toHaveValue('12.34')
    fireEvent.change(input, { target: { value: 'abc' } })
    expect(change).toHaveBeenCalledTimes(1)
    fireEvent.change(input, { target: { value: '0' } })
    expect(change).toHaveBeenLastCalledWith(null)
    fireEvent.change(input, { target: { value: '' } })
    expect(change).toHaveBeenLastCalledWith(null)
  })

  it('resynchronizes an externally changed amount and displays the inclusive range hint', () => {
    const change = vi.fn()
    const { rerender } = render(<AmountInput value={10} onChange={change} min={20} max={50} />)
    expect(screen.getByRole('textbox')).toHaveAttribute('placeholder', '20 - 50')
    rerender(<AmountInput value={50} onChange={change} min={20} max={50} />)
    expect(screen.getByRole('textbox')).toHaveValue('50')
    expect(screen.getByTestId('quick-amount-50')).toHaveAttribute('aria-pressed', 'true')
    expect(change).not.toHaveBeenCalled()
  })

  it('quotes bonus credit and discount payment independently for each quick amount', () => {
    const { rerender } = render(<AmountInput value={null} onChange={vi.fn()} currency="USD" bonusTiers={[{ min_amount: 100, bonus_percent: 20 }]} bonusMode="bonus" />)
    expect(screen.getByTestId('quick-amount-100')).toHaveTextContent('+20%')
    expect(within(screen.getByTestId('quick-amount-100')).getByTestId('quick-amount-credited')).toHaveTextContent('$120.00')
    rerender(<AmountInput value={null} onChange={vi.fn()} currency="USD" bonusTiers={[{ min_amount: 100, bonus_percent: 20 }]} bonusMode="discount" />)
    expect(screen.getByTestId('quick-amount-100')).toHaveTextContent('20% OFF')
    expect(within(screen.getByTestId('quick-amount-100')).getByTestId('quick-amount-credited')).toHaveTextContent('payment.rechargeBonus.payShort')
  })

  it('restores the last typed amount rather than a stale prop', () => {
    const change = vi.fn()
    render(<AmountInput value={null} onChange={change} />)
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: '12.50' } })
    fireEvent.change(input, { target: { value: '12.500' } })
    expect(input).toHaveValue('12.50')
    expect(change.mock.calls).toEqual([[12.5]])
  })

  it('renders no badge or second line when no bonus tiers are configured', () => {
    render(<AmountInput value={null} onChange={vi.fn()} amounts={[50, 100, 500]} />)
    expect(screen.queryByTestId('quick-amount-bonus-badge')).not.toBeInTheDocument()
    expect(screen.queryByTestId('quick-amount-credited')).not.toBeInTheDocument()
  })
})
