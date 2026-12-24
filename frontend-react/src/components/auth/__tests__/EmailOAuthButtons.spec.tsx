import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { EmailOAuthButtons, type EmailOAuthButtonsProps } from '../EmailOAuthButtons'

vi.mock('react-i18next', () => ({ useTranslation: () => ({
  t: (key: string, options?: { providerName: string }) => options ? 'Sign in with ' + options.providerName : key,
}) }))

// Successful requests preserve referral and redirect, with no direct navigation.
// Check blank codes, single or paired labels, no providers and disabled actions.
describe('EmailOAuthButtons', () => {
  const onStart = vi.fn()
  beforeEach(() => { onStart.mockClear(); sessionStorage.clear(); localStorage.clear() })
  function mount(props: Omit<EmailOAuthButtonsProps, 'onStart'>) {
    return render(<MemoryRouter initialEntries={['/login?redirect=%2Fbilling%3Fplan%3Dpro&aff=AFF123']}>
      <EmailOAuthButtons {...props} onStart={onStart} />
    </MemoryRouter>)
  }

  it('emits the GitHub OAuth request with redirect and affiliate parameters', () => {
    mount({ githubEnabled: true, affCode: ' AFF456 ', promoCode: ' PROMO789 ' })
    fireEvent.click(screen.getByRole('button'))
    expect(onStart).toHaveBeenCalledExactlyOnceWith({ provider: 'github', params: {
      redirect: '/billing?plan=pro', aff_code: 'AFF456', promo_code: 'PROMO789',
    } })
    expect(sessionStorage.getItem('oauth_aff_code')).toBe('AFF456')
    expect(sessionStorage.getItem('email_oauth_pending_provider')).toBe('github')
  })
  it('emits the Google provider without navigating directly', () => {
    const original = location.href
    mount({ googleEnabled: true })
    fireEvent.click(screen.getByRole('button'))
    expect(onStart).toHaveBeenCalledExactlyOnceWith({ provider: 'google', params: { redirect: '/billing?plan=pro', aff_code: 'AFF123' } })
    expect(sessionStorage.getItem('email_oauth_pending_provider')).toBe('google')
    expect(sessionStorage.getItem('oauth_aff_code')).toBe('AFF123')
    expect(location.href).toBe(original)
  })
  it('omits an empty promo code from the OAuth request', () => {
    mount({ githubEnabled: true, promoCode: '  ' })
    fireEvent.click(screen.getByRole('button'))
    expect(onStart).toHaveBeenCalledExactlyOnceWith({ provider: 'github', params: { redirect: '/billing?plan=pro', aff_code: 'AFF123' } })
  })
  it('uses a full-width descriptive button when only GitHub is enabled', () => {
    mount({ githubEnabled: true })
    const button = screen.getByRole('button', { name: 'Sign in with GitHub' })
    expect(button).toHaveClass('w-full', 'h-12')
    expect(button.parentElement).not.toHaveClass('sm:grid-cols-2')
  })
  it('uses compact labels and two columns when GitHub and Google are both enabled', () => {
    mount({ githubEnabled: true, googleEnabled: true })
    const buttons = screen.getAllByRole('button')
    expect(buttons.map(button => button.textContent)).toEqual(['GitHub', 'Google'])
    expect(buttons[0].parentElement).toHaveClass('grid-cols-1', 'sm:grid-cols-2')
  })
  it('omits the divider with no provider and stores nothing on disabled clicks', () => {
    expect(mount({}).container).toBeEmptyDOMElement()
    mount({ googleEnabled: true, disabled: true })
    fireEvent.click(screen.getByRole('button'))
    expect(onStart).not.toHaveBeenCalled()
    expect(sessionStorage.length).toBe(0)
    expect(localStorage.length).toBe(0)
  })
})
