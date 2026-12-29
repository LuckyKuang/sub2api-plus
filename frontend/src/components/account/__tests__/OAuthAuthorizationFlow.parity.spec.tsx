import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import OAuthAuthorizationFlow from '../OAuthAuthorizationFlow'

const mocks = vi.hoisted(() => ({ capabilities: vi.fn(), copy: vi.fn(), setups: [] as Record<string, any>[] }))
vi.mock('@/api/admin', () => ({ adminAPI: { grok: { getCapabilities: mocks.capabilities } } }))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return { ...actual, useSetup: (setup: Parameters<typeof actual.useSetup>[0], props: unknown) => {
    const state = actual.useSetup(setup, props)
    mocks.setups.push(state)
    return state
  } }
})
vi.mock('@/lib/compatServices', () => ({ useClipboard: () => ({ copied: false, copyToClipboard: mocks.copy }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('i18next', () => ({
  default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en', exists: () => true, getResource: () => undefined },
}))

const state = () => mocks.setups.at(-1)!
const renderFlow = (props: Record<string, unknown>) => render(<OAuthAuthorizationFlow addMethod="oauth" {...props} />)

describe('OAuthAuthorizationFlow platform flows', () => {
  it('renders antigravity platform title and notices', () => {
    renderFlow({ platform: 'antigravity', showCookieOption: false })
    expect(screen.getByText('admin.accounts.oauth.antigravity.title')).toBeInTheDocument()
    expect(screen.getByText('admin.accounts.oauth.proxyWarning')).toBeInTheDocument()
    expect(state().oauthImportantNotice.value).toBe('admin.accounts.oauth.antigravity.importantNotice')
  })

  it('renders anthropic platform title and notices', () => {
    renderFlow({ platform: 'anthropic', showCookieOption: false })
    expect(screen.getByText('admin.accounts.oauth.title')).toBeInTheDocument()
    expect(screen.getByText('admin.accounts.oauth.proxyWarning')).toBeInTheDocument()
    expect(state().oauthImportantNotice.value).toBe('')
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
