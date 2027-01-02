import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import type { OAuthLoginStart } from '@/api/auth'
import { resolveAffiliateReferralCode, storeOAuthAffiliateCode } from '@/utils/oauthAffiliate'
import { OAuthDivider } from './OAuthDivider'

export function DingTalkOAuthSection({ disabled, affCode, showDivider = true, onStart }: {
  disabled?: boolean; affCode?: string; showDivider?: boolean; onStart(request: OAuthLoginStart): void
}) {
  const { t } = useTranslation()
  const [query] = useSearchParams()
  function startLogin() {
    const redirectTo = query.get('redirect') || '/dashboard'
    storeOAuthAffiliateCode(resolveAffiliateReferralCode(affCode, query.get('aff'), query.get('aff_code')))
    onStart({ provider: 'dingtalk', params: { redirect: redirectTo } })
  }
  return (
    <div className="space-y-4">
      <button type="button" disabled={disabled} className="btn btn-secondary w-full" onClick={startLogin}>
        <svg className="icon mr-2" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" width="20" height="20" aria-hidden="true" style={{ flexShrink: 0 }}>
          <circle cx="12" cy="12" r="12" fill="#1677FF" />
          <text x="12" y="17" fontFamily="sans-serif" fontSize="13" fontWeight="bold" fill="white" textAnchor="middle">D</text>
        </svg>
        {t('auth.dingtalk.signIn')}
      </button>
      {showDivider && <OAuthDivider />}
    </div>
  )
}
