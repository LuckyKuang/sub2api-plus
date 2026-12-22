import { useTranslation } from 'react-i18next'
import { PlatformTypeBadge } from '@/components/common/PlatformTypeBadge'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { sanitizeUrl } from '@/utils/url'
import { normalizePlanType } from '@/utils/planType'
import type { Account } from '@/types'

function text(...values: unknown[]) {
  return values.find((v): v is string => typeof v === 'string' && !!v.trim())
}

function record(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function fresh(timestamp: unknown) {
  if (typeof timestamp !== 'string') return false
  const age = Date.now() - Date.parse(timestamp)
  return age >= -5 * 60_000 && age <= 24 * 60 * 60_000
}

function hasHeavyQuota(snapshot?: Record<string, unknown>) {
  if (!snapshot) return false
  if (normalizePlanType(text(snapshot.plan_from_45_responses)) === 'supergrokheavy' && fresh(snapshot.plan_from_45_responses_at)) return true
  const model = text(snapshot.model)?.trim() ?? ''
  if (!/^(?:x-?ai\/)?grok-4\.5(?:-|$)/i.test(model) || !fresh(snapshot.last_headers_seen_at || snapshot.updated_at)) return false
  return Number(record(snapshot.requests)?.limit) >= 8300 || Number(record(snapshot.tokens)?.limit) >= 53_000_000
}

// SuperGrokPro covers both plans. Only the 4.5 Responses window can disambiguate it.
function planType({ platform, credentials, extra, parent_plan_type }: Account) {
  const fallback = text(credentials?.plan_type, parent_plan_type)
  if (platform !== 'grok') return fallback
  const tier = text(credentials?.subscription_tier)
  const ambiguous = normalizePlanType(tier) === 'supergrokpro'
  if (tier && !ambiguous) return tier
  const billing = text(record(extra?.grok_billing_snapshot)?.plan)
  const usage = record(extra?.grok_usage_snapshot)
  const legacy = record(extra?.grok_quota_snapshot)
  if ((ambiguous || ['supergrok', 'supergrokpro'].includes(normalizePlanType(billing))) && hasHeavyQuota(usage ?? legacy)) return 'SuperGrok Heavy'
  if (ambiguous) return billing ?? 'SuperGrok'
  return text(billing, usage?.subscription_tier, legacy?.subscription_tier, extra?.subscription_tier, fallback)
}

export function AccountNameCell({ account }: { account: Account }) {
  const { extra, credentials, name, type, parent_email, parent_chatgpt_account_id } = account
  const base = type === 'apikey' ? sanitizeUrl(text(credentials?.base_url) ?? '') : ''
  const site = base && new URL(base).origin
  const email = text(extra?.email_address, extra?.email, credentials?.email, parent_email)
  return <div className="flex flex-col">
    {site ? <div className="self-start">
      <HelpTooltip content={site} widthClass="w-max max-w-sm break-all" triggerContent={
        <a href={site} target="_blank" rel="noopener noreferrer" className="border-b border-dotted border-[var(--surface-edge)] font-medium text-gray-900 dark:text-white">{name}</a>
      } />
    </div> : <span className="font-medium text-gray-900 dark:text-white">{name}</span>}
    {email && <span className="max-w-[200px] truncate text-xs surface-muted" title={parent_chatgpt_account_id ? email + ' · ' + parent_chatgpt_account_id : email}>{email}</span>}
  </div>
}

export function AccountPlatformCell({ account }: { account: Account }) {
  const { t } = useTranslation()
  const { platform, type, extra, credentials } = account
  const assist = platform === 'antigravity' && record(extra?.load_code_assist)
  const tier = assist && text(record(assist.paidTier)?.id, record(assist.currentTier)?.id)
  const tierBadge = tier === 'free-tier' ? [t('admin.accounts.tier.free'), 'surface-inset surface-muted']
    : tier === 'g1-pro-tier' ? [t('admin.accounts.tier.pro'), 'bg-blue-100/[0.15] text-blue-600 dark:bg-blue-900/40 dark:text-blue-300']
    : tier === 'g1-ultra-tier' ? [t('admin.accounts.tier.ultra'), 'bg-purple-100/[0.15] text-purple-600 dark:bg-purple-900/40 dark:text-purple-300'] : null
  return <div className="flex flex-wrap items-center gap-1">
    <PlatformTypeBadge platform={platform} type={type} authMode={text(credentials?.auth_mode)} planType={planType(account)}
      privacyMode={text(extra?.privacy_mode, account.parent_privacy_mode)}
      subscriptionExpiresAt={text(credentials?.subscription_expires_at, account.parent_subscription_expires_at)} />
    {tierBadge && <span className={'inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ' + tierBadge[1]}>{tierBadge[0]}</span>}
  </div>
}
