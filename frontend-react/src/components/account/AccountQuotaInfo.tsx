import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Account, GeminiCredentials } from '@/types'

const PURPLE = 'bg-purple-100/[0.15] text-purple-600 dark:bg-purple-900/40 dark:text-purple-300'
const BLUE = 'bg-blue-100/[0.15] text-blue-600 dark:bg-blue-900/40 dark:text-blue-300'
const MUTED = 'surface-inset surface-muted'

/** Port of components/account/AccountQuotaInfo.vue. */
export function AccountQuotaInfo({ account }: { account: Account }) {
  const { t } = useTranslation()
  const [now, setNow] = useState(() => new Date())
  const creds = account.credentials as GeminiCredentials | undefined
  const tierRaw = (creds?.tier_id || '').toString().trim()
  const tier = tierRaw.toLowerCase()
  const upper = tierRaw.toUpperCase()
  const isCodeAssist = creds?.oauth_type === 'code_assist' || (!creds?.oauth_type && !!creds?.project_id)
  const isGoogleOne = creds?.oauth_type === 'google_one'
  const resetTime = account.rate_limit_reset_at ? Date.parse(account.rate_limit_reset_at) : NaN
  const isRateLimited = !!account.rate_limit_reset_at && !Number.isNaN(resetTime) && resetTime > now.getTime()
  useEffect(() => {
    if (!isRateLimited) return
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [isRateLimited])
  if (account.platform !== 'gemini') return null

  let tierLabel: string
  let tierBadgeClass: string
  if (isCodeAssist) {
    tierLabel = tier === 'gcp_enterprise' ? 'GCP Enterprise' : tier === 'gcp_standard' ? 'GCP Standard'
      : upper.includes('ULTRA') || upper.includes('ENTERPRISE') ? 'GCP Enterprise' : upper ? `GCP ${upper}` : 'GCP'
    tierBadgeClass = tier === 'gcp_enterprise' ? PURPLE : tier === 'gcp_standard' ? BLUE
      : upper.includes('ULTRA') || upper.includes('ENTERPRISE') ? PURPLE : BLUE
  } else if (isGoogleOne) {
    tierLabel = tier === 'google_ai_ultra' ? 'Google AI Ultra' : tier === 'google_ai_pro' ? 'Google AI Pro' : tier === 'google_one_free' ? 'Google One Free'
      : upper === 'AI_PREMIUM' ? 'Google AI Pro' : upper === 'GOOGLE_ONE_UNLIMITED' ? 'Google AI Ultra' : upper ? `Google One ${upper}` : 'Google One'
    tierBadgeClass = tier === 'google_ai_ultra' ? PURPLE : tier === 'google_ai_pro' ? BLUE : tier === 'google_one_free' ? MUTED
      : upper === 'GOOGLE_ONE_UNLIMITED' ? PURPLE : upper === 'AI_PREMIUM' ? BLUE : MUTED
  } else {
    tierLabel = tier === 'aistudio_paid' ? 'AI Studio Pay-as-you-go' : tier === 'aistudio_free' ? 'AI Studio Free Tier' : 'AI Studio'
    tierBadgeClass = tier === 'aistudio_paid' ? BLUE : tier === 'aistudio_free' ? MUTED : BLUE
  }
  const diffMs = resetTime - now.getTime()
  const isUrgent = !Number.isNaN(resetTime) && diffMs > 0 && diffMs < 60000
  const resetCountdown = (() => {
    if (!account.rate_limit_reset_at) return ''
    if (Number.isNaN(resetTime)) return '-'
    if (diffMs <= 0) return t('admin.accounts.gemini.rateLimit.now')
    const s = Math.floor(diffMs / 1000)
    const m = Math.floor(s / 60)
    const h = Math.floor(m / 60)
    if (m < 1) return `${s}s`
    if (h < 1) return `${m}m ${s % 60}s`
    return `${h}h ${m % 60}m`
  })()
  return <div>
    <div className="mb-1 flex items-center gap-1">
      <span className={`badge text-xs px-2 py-0.5 rounded font-medium ${tierBadgeClass}`}>{tierLabel}</span>
    </div>
    <div className="text-xs surface-muted">
      {!isRateLimited ? <span>{t('admin.accounts.gemini.rateLimit.unlimited')}</span>
        : <span className={`font-medium ${isUrgent ? 'text-red-600 dark:text-red-400 animate-pulse' : 'text-amber-600 dark:text-amber-400'}`}>{t('admin.accounts.gemini.rateLimit.limited', { time: resetCountdown })}</span>}
    </div>
  </div>
}
export default AccountQuotaInfo
