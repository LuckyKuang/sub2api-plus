import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import PlatformUsageBreakdown from '../PlatformUsageBreakdown'

vi.mock('i18next', () => ({
  default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn() },
}))

describe('PlatformUsageBreakdown touch controls', () => {
  it('opens details by tapping and dismisses them with another tap, Escape or blur', async () => {
    render(<PlatformUsageBreakdown today={1} total={2} byPlatform={[{ platform: 'openai', today_actual_cost: 1, total_actual_cost: 2 }]} />)
    await act(async () => { await Promise.resolve() })
    const trigger = screen.getByRole('button')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('OpenAI')).toBeInTheDocument()
    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(trigger)
    fireEvent.keyDown(trigger, { key: 'Escape' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(trigger)
    fireEvent.blur(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })

  it('does not show a details control for zero usage', () => {
    render(<PlatformUsageBreakdown today={0} total={0} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
