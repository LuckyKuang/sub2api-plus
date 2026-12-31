import { useTranslation } from 'react-i18next'

/** The "or continue with" divider duplicated in every legacy OAuth section. */
export function OAuthDivider() {
  const { t } = useTranslation()
  return (
    <div className="flex items-center gap-3">
      <div className="h-px flex-1 bg-linear-to-r from-transparent to-[var(--surface-edge)]"></div>
      <span className="text-xs surface-muted">{t('auth.oauthOrContinue')}</span>
      <div className="h-px flex-1 bg-linear-to-l from-transparent to-[var(--surface-edge)]"></div>
    </div>
  )
}
