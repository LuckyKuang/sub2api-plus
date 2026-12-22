import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import GrokBaseUrlPresets from '../GrokBaseUrlPresets'

vi.mock('i18next', () => ({
  default: {
    t: (key: string) => `translated:${key}`,
    resolvedLanguage: 'en',
    language: 'en',
    on: vi.fn(),
    off: vi.fn(),
  },
}))

describe('GrokBaseUrlPresets', () => {
  it('renders translated and explicit labels without protocol and emits the selected URL', () => {
    const onSelect = vi.fn()
    render(<GrokBaseUrlPresets onSelect={onSelect} className="preset-row" />)

    const buttons = screen.getAllByTestId('grok-base-url-preset')
    expect(buttons).toHaveLength(5)
    expect(buttons[0]).toHaveTextContent('translated:admin.accounts.grokCustomBaseUrl.presets.cli')
    expect(buttons[0]).toHaveTextContent('(cli-chat-proxy.grok.com/v1)')
    expect(buttons[2]).toHaveTextContent('us-east-1')
    expect(buttons[2]).toHaveTextContent('(us-east-1.api.x.ai/v1)')
    expect(buttons[0]!.parentElement).toHaveClass('preset-row')

    fireEvent.click(buttons[2]!)
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('https://us-east-1.api.x.ai/v1')
  })

  it('does not throw when no selection handler is provided', () => {
    render(<GrokBaseUrlPresets />)

    fireEvent.click(screen.getAllByTestId('grok-base-url-preset')[0]!)
    expect(screen.getAllByTestId('grok-base-url-preset')).toHaveLength(5)
  })
})
