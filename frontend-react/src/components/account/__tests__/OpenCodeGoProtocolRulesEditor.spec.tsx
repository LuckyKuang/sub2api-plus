import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import OpenCodeGoProtocolRulesEditor from '../OpenCodeGoProtocolRulesEditor'
import type { OpenCodeGoProtocolRule } from '../credentialsBuilder'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

describe('OpenCodeGoProtocolRulesEditor protocol sets', () => {
  it('toggles additional protocols in protocol order', () => {
    const rows: OpenCodeGoProtocolRule[] = [{ pattern: 'gpt-*', protocol: 'anthropic' }]
    const view = render(<OpenCodeGoProtocolRulesEditor rows={rows} platform="command_code" plan="payg" />)
    expect(screen.queryByTestId('opencode-go-protocol-extra-0-anthropic')).not.toBeInTheDocument()
    const responses = screen.getByTestId('opencode-go-protocol-extra-0-responses')
    expect(responses).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(responses)
    fireEvent.click(screen.getByTestId('opencode-go-protocol-extra-0-chat_completions'))
    expect(rows[0]!.extraProtocols).toEqual(['chat_completions', 'responses'])
    view.rerender(<OpenCodeGoProtocolRulesEditor rows={rows} platform="command_code" plan="payg" />)
    expect(responses).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(responses)
    fireEvent.click(screen.getByTestId('opencode-go-protocol-extra-0-chat_completions'))
    expect(rows[0]).toEqual({ pattern: 'gpt-*', protocol: 'anthropic' })
  })

  it('swaps the preferred protocol within the set and replaces it otherwise', () => {
    const rows: OpenCodeGoProtocolRule[] = [
      { pattern: 'gpt-*', protocol: 'responses', extraProtocols: ['chat_completions'] },
      { pattern: 'grok-*', protocol: 'chat_completions' }
    ]
    render(<OpenCodeGoProtocolRulesEditor rows={rows} />)
    fireEvent.click(within(screen.getByTestId('opencode-go-protocol-select-0')).getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: 'admin.accounts.cnProviders.apiProtocol.chatCompletions' }))
    expect(rows[0]).toEqual({ pattern: 'gpt-*', protocol: 'chat_completions', extraProtocols: ['responses'] })
    fireEvent.click(within(screen.getByTestId('opencode-go-protocol-select-0')).getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: 'admin.accounts.cnProviders.apiProtocol.anthropic' }))
    expect(rows[0]).toEqual({ pattern: 'gpt-*', protocol: 'anthropic', extraProtocols: ['responses'] })
    fireEvent.click(within(screen.getByTestId('opencode-go-protocol-select-1')).getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: 'admin.accounts.cnProviders.apiProtocol.responses' }))
    expect(rows[1]).toEqual({ pattern: 'grok-*', protocol: 'responses' })
  })

  it('describes the model-list fallback only for providers with a model catalog', () => {
    const view = render(<OpenCodeGoProtocolRulesEditor rows={[]} platform="command_code" plan="payg" />)
    expect(screen.getByTestId('opencode-go-protocol-fallback')).toHaveTextContent('admin.accounts.opencodeGo.protocolRules.catalogFallback')
    view.rerender(<OpenCodeGoProtocolRulesEditor rows={[]} platform="opencode_go" plan="go" />)
    expect(screen.getByTestId('opencode-go-protocol-fallback')).toHaveTextContent('admin.accounts.opencodeGo.protocolRules.fallback')
  })
})
