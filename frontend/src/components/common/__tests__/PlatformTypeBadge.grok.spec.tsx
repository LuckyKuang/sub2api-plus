import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import PlatformTypeBadge from '../PlatformTypeBadge'
import { GrokFreeIcon } from '../GrokFreeIcon'
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

// Free and paid marks are exclusive. Platform and auth changes cannot
// leave the previous label behind. Never show a free plan expiration.
describe('PlatformTypeBadge Grok plans', () => {
  it('renders FREE and BASIC as Grok Free with a lightweight plan icon', () => {
    const view = render(<PlatformTypeBadge platform="grok" type="oauth" planType="BASIC" subscriptionExpiresAt="2027-01-01" />)
    expect(screen.getByText('Grok Free')).toBeVisible()
    expect(screen.getByTestId('grok-free-plan-icon')).toBeInTheDocument()
    expect(screen.queryByTestId('grok-plan-icon')).toBeNull()
    expect(view.container).not.toHaveTextContent('2027-01-01')
    view.rerender(<PlatformTypeBadge platform="grok" type="oauth" planType="FREE" />)
    expect(screen.getByText('Grok Free')).toBeVisible()
    expect(screen.getByTestId('grok-free-plan-icon')).toBeInTheDocument()
  })
  it('keeps SuperGrok labels compatible and marks paid Grok plans', () => {
    const view = render(<PlatformTypeBadge platform="grok" type="oauth" planType="SuperGrok Heavy" />)
    expect(screen.getByText('SuperGrok Heavy')).toBeVisible()
    expect(screen.getByTestId('grok-plan-icon')).toBeInTheDocument()
    expect(screen.queryByTestId('grok-free-plan-icon')).toBeNull()
    expect(view.container.innerHTML).toContain('bg-purple-100')
    view.rerender(<PlatformTypeBadge platform="openai" type="oauth" planType="free" />)
    expect(screen.getByText('Free')).toBeVisible()
    expect(screen.queryByText('Grok Free')).toBeNull()
    expect(screen.queryByTestId('grok-plan-icon')).toBeNull()
  })
  it('colors free gray, SuperGrok cyan, and Heavy purple', () => {
    const show = (plan: string) => render(<PlatformTypeBadge platform="grok" type="oauth" planType={plan} />).container
    const free = show('free')
    expect(free.innerHTML).toContain('surface-inset')
    expect(free.innerHTML).not.toMatch(/bg-(purple|cyan)-100/)
    for (const [sku, label, color] of [['supergrok', 'SuperGrok', 'cyan'], ['Heavy', 'Heavy', 'purple'], ['supergrok_lite', 'SuperGrok Lite', 'cyan']]) {
      const view = show(sku)
      expect(view).toHaveTextContent(label)
      expect(view.innerHTML).toContain('bg-' + color + '-100')
      // PlatformTypeBadge.vue lists SuperGrok and Heavy for the bolt, but not Lite.
      const bolt = view.querySelector('[data-testid=grok-plan-icon]')
      if (sku === 'supergrok_lite') expect(bolt).toBeNull()
      else expect(bolt).toBeInTheDocument()
      expect(view.querySelector('[data-testid=grok-free-plan-icon]')).toBeNull()
    }
  })
  it('uses a dedicated 12px currentColor Grok mark with a Free sparkle', () => {
    const { container } = render(<GrokFreeIcon />)
    const mark = container.querySelector('svg')!
    expect(mark).toHaveAttribute('fill', 'currentColor')
    expect(mark).toHaveClass('h-3', 'w-3')
    expect(mark.querySelectorAll('path')).toHaveLength(2)
  })
})

describe('PlatformTypeBadge OpenAI authentication modes', () => {
  it('distinguishes Agent Identity, PAT, and OAuth accounts', () => {
    const view = render(<PlatformTypeBadge platform="openai" type="oauth" authMode="agentIdentity" />)
    expect(screen.getByText('Agent Identity')).toBeVisible()
    view.rerender(<PlatformTypeBadge platform="openai" type="oauth" authMode="personalAccessToken" />)
    expect(screen.getByText('PAT')).toBeVisible()
    expect(screen.queryByText('Agent Identity')).toBeNull()
    view.rerender(<PlatformTypeBadge platform="openai" type="oauth" />)
    expect(screen.getByText('OAuth')).toBeVisible()
  })
})

describe('PlatformTypeBadge MiniMax', () => {
  it('labels MiniMax API keys as MiniMax, not Gemini', () => {
    const { container } = render(<PlatformTypeBadge platform="minimax" type="apikey" />)
    expect(container).toHaveTextContent('MiniMax')
    expect(container).toHaveTextContent('Key')
    expect(container).not.toHaveTextContent('Gemini')
    expect(container.innerHTML).toContain('bg-rose-100')
  })
})
