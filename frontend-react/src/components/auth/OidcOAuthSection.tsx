import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import type { OAuthLoginStart } from '@/api/auth'
import { resolveAffiliateReferralCode, storeOAuthAffiliateCode } from '@/utils/oauthAffiliate'
import { OAuthDivider } from './OAuthDivider'

export function OidcOAuthSection({ disabled, affCode, providerName = 'OIDC', showDivider = true, onStart }: {
  disabled?: boolean; affCode?: string; providerName?: string; showDivider?: boolean; onStart(request: OAuthLoginStart): void
}) {
  const { t } = useTranslation()
  const [query] = useSearchParams()
  const normalizedProviderName = providerName?.trim() || 'OIDC'
  const providerInitial = normalizedProviderName.charAt(0).toUpperCase() || 'O'
  function startLogin() {
    const redirectTo = query.get('redirect') || '/dashboard'
    storeOAuthAffiliateCode(resolveAffiliateReferralCode(affCode, query.get('aff'), query.get('aff_code')))
    onStart({ provider: 'oidc', params: { redirect: redirectTo } })
  }
  return (
    <div className="space-y-4">
      <button type="button" disabled={disabled} className="btn btn-secondary w-full" onClick={startLogin}>
        <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary-100/[0.15] text-xs font-semibold text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">
          {providerInitial}
        </span>
        {t('auth.oidc.signIn', { providerName: normalizedProviderName })}
      </button>
      {showDivider && <OAuthDivider />}
    </div>
  )
}
