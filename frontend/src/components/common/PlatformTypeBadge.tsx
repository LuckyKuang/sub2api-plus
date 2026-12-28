import { useTranslation } from 'react-i18next'
import type { AccountPlatform, AccountType } from '@/types'
import { platformLabel as sharedPlatformLabel } from '@/utils/platformColors'
import { normalizePlanType, openAIPlanTypeLabel } from '@/utils/planType'
import { Icon } from './Icon'
import { PlatformIcon } from './PlatformIcon'
import { GrokFreeIcon } from './GrokFreeIcon'

const PLATFORM_CLASS: Record<string, string> = {
  anthropic: 'bg-orange-100/[0.15] text-orange-700 dark:bg-orange-900/30 dark:text-orange-400',
  openai: 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
  antigravity: 'bg-purple-100/[0.15] text-purple-700 dark:bg-purple-900/30 dark:text-purple-400',
  grok: 'surface-inset surface-muted',
  kimi: 'bg-pink-100/[0.15] text-pink-700 dark:bg-pink-900/30 dark:text-pink-400',
  zhipu: 'bg-indigo-100/[0.15] text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400',
  deepseek: 'bg-teal-100/[0.15] text-teal-700 dark:bg-teal-900/30 dark:text-teal-400',
  stepfun: 'bg-cyan-100/[0.15] text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400',
  minimax: 'bg-rose-100/[0.15] text-rose-700 dark:bg-rose-900/30 dark:text-rose-400',
}
const PLATFORM_FALLBACK = 'bg-blue-100/[0.15] text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'
const TYPE_CLASS: Record<string, string> = {
  anthropic: 'bg-orange-100/[0.15] text-orange-600 dark:bg-orange-900/30 dark:text-orange-400',
  openai: 'bg-emerald-100/[0.15] text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400',
  antigravity: 'bg-purple-100/[0.15] text-purple-600 dark:bg-purple-900/30 dark:text-purple-400',
  grok: 'surface-inset surface-muted',
  kimi: 'bg-pink-100/[0.15] text-pink-600 dark:bg-pink-900/30 dark:text-pink-400',
  zhipu: 'bg-indigo-100/[0.15] text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400',
  deepseek: 'bg-teal-100/[0.15] text-teal-600 dark:bg-teal-900/30 dark:text-teal-400',
  stepfun: 'bg-cyan-100/[0.15] text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400',
  minimax: 'bg-rose-100/[0.15] text-rose-600 dark:bg-rose-900/30 dark:text-rose-400',
}
const TYPE_FALLBACK = 'bg-blue-100/[0.15] text-blue-600 dark:bg-blue-900/30 dark:text-blue-400'

const SHIELD_CHECK = 'M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z'
const SHIELD_X = 'M12 9v3.75m0-10.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285zM12 18h.008v.008H12V18z'

/** Port of components/common/PlatformTypeBadge.vue. */
export function PlatformTypeBadge({ platform, type, authMode, planType, privacyMode, subscriptionExpiresAt }: {
  platform: AccountPlatform; type: AccountType; authMode?: string; planType?: string; privacyMode?: string; subscriptionExpiresAt?: string
}) {
  const { t } = useTranslation()
  const platformLabel = sharedPlatformLabel(platform)
  const normalizedAuthMode = (authMode || '').trim().toLowerCase().replace(/[\s_-]+/g, '')
  const typeLabel = (() => {
    if (platform === 'openai' && type === 'oauth') {
      if (normalizedAuthMode === 'agentidentity') return 'Agent Identity'
      if (normalizedAuthMode === 'personalaccesstoken') return 'PAT'
    }
    switch (type) {
      case 'oauth': return 'OAuth'
      case 'setup-token': return 'Token'
      case 'apikey': return 'Key'
      case 'bedrock': return 'AWS'
      case 'service_account': return 'Agent Platform (Vertex)'
      default: return type
    }
  })()
  const plan = normalizePlanType(planType)
  const planLabel = (() => {
    if (!plan) return ''
    if (platform === 'openai') {
      const label = openAIPlanTypeLabel(planType)
      if (label) return label
    }
    switch (plan) {
      case 'plus': return 'Plus'
      case 'team': return 'Team'
      case 'chatgptpro':
      case 'pro': return 'Pro'
      case 'free':
      case 'basic': return platform === 'grok' ? 'Grok Free' : 'Free'
      case 'supergrok': return 'SuperGrok'
      case 'supergroklite': return 'SuperGrok Lite'
      case 'supergrokplus': return 'SuperGrok Plus'
      case 'supergrokheavy': return 'SuperGrok Heavy'
      case 'heavy': return 'Heavy'
      case 'xbasic': return 'X Basic'
      case 'abnormal': return t('admin.accounts.subscriptionAbnormal')
      default: return planType
    }
  })()
  const isGrokFreePlan = platform === 'grok' && (plan === 'free' || plan === 'basic' || plan === 'xbasic')
  const planIconName = platform === 'grok' && (plan === 'supergrok' || plan === 'supergrokheavy' || plan === 'heavy' || plan.includes('heavy')) ? 'bolt' as const : null
  const platformClass = PLATFORM_CLASS[platform] ?? PLATFORM_FALLBACK
  const typeClass = TYPE_CLASS[platform] ?? TYPE_FALLBACK
  const planBadgeClass = (() => {
    if (plan === 'abnormal') return 'bg-red-100/[0.15] text-red-600 dark:bg-red-900/30 dark:text-red-400'
    if (plan === 'free' || plan === 'basic' || plan === 'xbasic') return 'surface-inset surface-muted'
    if (platform === 'grok' && plan) {
      if (plan.includes('heavy')) return 'bg-purple-100/[0.15] text-purple-600 dark:bg-purple-900/30 dark:text-purple-300'
      if (plan.includes('supergrok')) return 'bg-cyan-100/[0.15] text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-300'
      return 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
    }
    if (plan === 'plus') return 'bg-sky-100/[0.15] text-sky-700 dark:bg-sky-900/30 dark:text-sky-300'
    if (plan === 'team' || plan === 'selfservebusinessprolite' ||
      (platform === 'openai' && ['selfservebusinessusagebased', 'business', 'enterprise', 'ent26', 'enterprisecbpautomation', 'enterprisecbpusagebased', 'edu', 'eduplus', 'edupro'].includes(plan))) {
      return 'bg-indigo-100/[0.15] text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300'
    }
    if (plan === 'pro' || plan === 'chatgptpro' || plan === 'prolite' || (platform === 'openai' && plan === 'promax')) {
      return 'bg-violet-100/[0.15] text-violet-700 dark:bg-violet-900/30 dark:text-violet-300'
    }
    return typeClass
  })()
  const expiresLabel = (() => {
    if (!subscriptionExpiresAt || !planType) return ''
    if (plan === 'free' || plan === 'basic' || plan === 'xbasic') return ''
    const d = new Date(subscriptionExpiresAt)
    if (isNaN(d.getTime())) return ''
    return `${t('admin.accounts.subscriptionExpires')} ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })()
  const privacyBadge = (() => {
    if (type !== 'oauth' || !privacyMode) return null
    if (platform !== 'openai' && platform !== 'antigravity') return null
    const green = 'bg-green-100/[0.15] text-green-600 dark:bg-green-900/30 dark:text-green-400'
    const yellow = 'bg-yellow-100/[0.15] text-yellow-600 dark:bg-yellow-900/30 dark:text-yellow-400'
    const red = 'bg-red-100/[0.15] text-red-600 dark:bg-red-900/30 dark:text-red-400'
    switch (privacyMode) {
      case 'training_off': return { label: 'Private', icon: SHIELD_CHECK, title: t('admin.accounts.privacyTrainingOff'), class: green }
      case 'training_set_cf_blocked': return { label: 'CF', icon: SHIELD_X, title: t('admin.accounts.privacyCfBlocked'), class: yellow }
      case 'training_set_failed': return { label: 'Fail', icon: SHIELD_X, title: t('admin.accounts.privacyFailed'), class: red }
      case 'privacy_set': return { label: 'Private', icon: SHIELD_CHECK, title: t('admin.accounts.privacyAntigravitySet'), class: green }
      case 'privacy_set_failed': return { label: 'Fail', icon: SHIELD_X, title: t('admin.accounts.privacyAntigravityFailed'), class: red }
      default: return null
    }
  })()
  return <div className="inline-flex flex-col gap-0.5 text-xs font-medium">
    <div className="inline-flex items-center overflow-hidden rounded-md">
      <span className={`inline-flex items-center gap-1 px-2 py-1 ${platformClass}`}>
        <PlatformIcon platform={platform} size="xs" />
        <span>{platformLabel}</span>
      </span>
      <span className={`inline-flex items-center gap-1 px-1.5 py-1 ${typeClass}`}>
        {type === 'oauth'
          ? <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" /></svg>
          : type === 'setup-token' ? <Icon name="shield" size="xs" />
          : type === 'service_account' ? <Icon name="cloud" size="xs" />
          : <Icon name="key" size="xs" />}
        <span>{typeLabel}</span>
      </span>
    </div>
    {(planLabel || privacyBadge) && <div className="inline-flex items-center overflow-hidden rounded-md">
      {planLabel && <span className={`inline-flex items-center gap-1 px-1.5 py-1 ${planBadgeClass}`}>
        {isGrokFreePlan ? <GrokFreeIcon data-testid="grok-free-plan-icon" />
          : planIconName ? <svg className="h-3 w-3" aria-hidden="true" data-testid="grok-plan-icon" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg> : null}
        <span>{planLabel}</span>
      </span>}
      {privacyBadge && <span className={`inline-flex items-center gap-1 px-1.5 py-1 ${privacyBadge.class}`} title={privacyBadge.title}>
        <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d={privacyBadge.icon} /></svg>
        <span>{privacyBadge.label}</span>
      </span>}
    </div>}
    {expiresLabel && <div className="text-[10px] leading-tight pl-0.5 surface-muted" title={subscriptionExpiresAt}>{expiresLabel}</div>}
  </div>
}
export default PlatformTypeBadge
