import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import type { OAuthLoginStart } from '@/api/auth'
import { resolveAffiliateReferralCode, storeOAuthAffiliateCode } from '@/utils/oauthAffiliate'
import { GitHubMark } from './GitHubMark'
import { GoogleMark } from './GoogleMark'
import { OAuthDivider } from './OAuthDivider'

type EmailOAuthProvider = 'github' | 'google'
const EMAIL_OAUTH_PENDING_PROVIDER_KEY = 'email_oauth_pending_provider'

export interface EmailOAuthButtonsProps {
  disabled?: boolean
  affCode?: string
  promoCode?: string
  githubEnabled?: boolean
  googleEnabled?: boolean
  showDivider?: boolean
  onStart(request: OAuthLoginStart): void
}

export function EmailOAuthButtons({ disabled, affCode, promoCode, githubEnabled, googleEnabled, showDivider = true, onStart }: EmailOAuthButtonsProps) {
  const { t } = useTranslation()
  const [query] = useSearchParams()
  const visibleProviders: EmailOAuthProvider[] = []
  if (githubEnabled) visibleProviders.push('github')
  if (googleEnabled) visibleProviders.push('google')
  if (visibleProviders.length === 0) return null
  const hasMultiple = visibleProviders.length > 1

  const providerLabel = (provider: EmailOAuthProvider) => {
    const name = provider === 'github' ? 'GitHub' : 'Google'
    return hasMultiple ? name : t('auth.emailOAuth.signIn', { providerName: name })
  }

  function startLogin(provider: EmailOAuthProvider) {
    const redirectTo = query.get('redirect') || '/dashboard'
    const affiliateCode = resolveAffiliateReferralCode(affCode, query.get('aff'), query.get('aff_code'))
    storeOAuthAffiliateCode(affiliateCode)
    window.sessionStorage.setItem(EMAIL_OAUTH_PENDING_PROVIDER_KEY, provider)
    const params: Record<string, string> = { redirect: redirectTo }
    if (affiliateCode) params.aff_code = affiliateCode
    const promo = promoCode?.trim()
    if (promo) params.promo_code = promo
    onStart({ provider, params })
  }

  return (
    <div className="space-y-4">
      {showDivider && <OAuthDivider />}
      <div className={['grid', 'grid-cols-1', 'gap-3', hasMultiple ? 'sm:grid-cols-2' : ''].filter(Boolean).join(' ')}>
        {visibleProviders.map(provider => (
          <button key={provider} type="button" disabled={disabled} className="btn btn-secondary h-12 w-full justify-center gap-2" onClick={() => startLogin(provider)}>
            {provider === 'github' ? <GitHubMark className="h-5 w-5 text-gray-800 dark:text-gray-100" /> : <GoogleMark className="h-5 w-5" />}
            <span className="font-medium">{providerLabel(provider)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
