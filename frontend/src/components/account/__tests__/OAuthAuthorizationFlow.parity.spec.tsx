import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import OAuthAuthorizationFlow from '../OAuthAuthorizationFlow'

const mocks = vi.hoisted(() => ({ capabilities: vi.fn(), copy: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI: { grok: { getCapabilities: mocks.capabilities } } }))
vi.mock('@/hooks/useClipboard', () => ({ useClipboard: () => ({ copied: false, copyToClipboard: mocks.copy }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('i18next', () => ({
  default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en', exists: () => true, getResource: () => undefined },
}))

const renderFlow = (props: Record<string, unknown>) => render(<OAuthAuthorizationFlow addMethod="oauth" {...props} />)

describe('OAuthAuthorizationFlow platform flows', () => {
  it('renders antigravity platform title and notices', () => {
    renderFlow({ platform: 'antigravity', showCookieOption: false })
    expect(screen.getByText('admin.accounts.oauth.antigravity.title')).toBeInTheDocument()
    expect(screen.getByText('admin.accounts.oauth.proxyWarning')).toBeInTheDocument()
  })

  it('renders anthropic platform title and notices', () => {
    renderFlow({ platform: 'anthropic', showCookieOption: false })
    expect(screen.getByText('admin.accounts.oauth.title')).toBeInTheDocument()
    expect(screen.getByText('admin.accounts.oauth.proxyWarning')).toBeInTheDocument()
    expect(screen.queryByText('admin.accounts.oauth.antigravity.importantNotice')).not.toBeInTheDocument()
  })

  it('renders the local-callback important notice for openai and grok', () => {
    const openai = renderFlow({ platform: 'openai', showCookieOption: false })
    expect(screen.getByText('admin.accounts.oauth.openai.importantNotice')).toBeInTheDocument()
    openai.unmount()

    const grok = renderFlow({ platform: 'grok', showCookieOption: false })
    expect(screen.getByText('admin.accounts.oauth.grok.importantNotice')).toBeInTheDocument()
    grok.unmount()
  })

  it('hides project id and proxy warning when disabled and falls back to platform title keys', () => {
    const gemini = renderFlow({ platform: 'gemini', showCookieOption: false, showProjectId: false })
    expect(screen.queryByPlaceholderText('admin.accounts.oauth.gemini.projectIdPlaceholder')).not.toBeInTheDocument()
    expect(screen.getByText('admin.accounts.oauth.gemini.stateWarningTitle')).toBeInTheDocument()
    expect(screen.getByText('admin.accounts.oauth.gemini.stateWarningDesc')).toBeInTheDocument()
    gemini.unmount()

    const anthropic = renderFlow({ platform: 'anthropic', showCookieOption: false, showProxyWarning: false })
    expect(screen.queryByText('admin.accounts.oauth.proxyWarning')).not.toBeInTheDocument()
    anthropic.unmount()

    renderFlow({ platform: 'custom', showCookieOption: false })
    expect(screen.getByText('admin.accounts.oauth.title')).toBeInTheDocument()
    expect(screen.getByText('admin.accounts.oauth.followSteps')).toBeInTheDocument()
  })
})
