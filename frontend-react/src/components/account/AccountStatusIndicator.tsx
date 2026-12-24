import { useTranslation } from 'react-i18next'
import type { Account } from '@/types'
import { Icon } from '@/components/common/Icon'
import { formatCountdown, formatCountdownWithSuffix, formatDateTime, formatDateTimeToMinute, formatTime } from '@/utils/format'

const SCOPE_ALIASES: Record<string, string> = {

  // Claude 系列
  'claude-fable-5-2': 'CFable52',
  'claude-mythos-5-2': 'CMythos52',
  'claude-fable-5-1': 'CFable51',
  'claude-fable-5': 'CFable5',
  'claude-opus-4-6': 'COpus46',
  'claude-opus-4-6-thinking': 'COpus46T',
  'claude-opus-4-7': 'COpus47',
  'claude-opus-4-8': 'COpus48',
  'claude-opus-5-6': 'COpus56',
  'claude-opus-5-5': 'COpus55',
  'claude-opus-5': 'COpus5',
  'claude-sonnet-4-6': 'CSon46',
  'claude-sonnet-4-5': 'CSon45',
  'claude-sonnet-4-5-thinking': 'CSon45T',
  'claude-sonnet-5-6': 'CSon56',
  'claude-sonnet-5-5': 'CSon55',
  'claude-sonnet-5': 'CSon5',
  // Gemini 2.5 系列
  'gemini-2.5-flash': 'G25F',
  'gemini-2.5-flash-lite': 'G25FL',
  'gemini-2.5-flash-thinking': 'G25FT',
  'gemini-2.5-pro': 'G25P',
  'gemini-2.5-flash-image': 'G25I',
  // Gemini 3.5 系列
  'gemini-3.5-flash': 'G35F',
  // Gemini 3 系列
  'gemini-3-flash': 'G3F',
  'gemini-3.1-pro-high': 'G3PH',
  'gemini-3.1-pro-low': 'G3PL',
  'gemini-3-pro-image': 'G3PI',
  'gemini-3.1-flash-image': 'G31FI',
  // 其他
  'gpt-oss-120b-medium': 'GPT120',
  'tab_flash_lite_preview': 'TabFL',
  // 旧版 scope 别名（兼容）
  claude: 'Claude',
  claude_sonnet: 'CSon',
  claude_opus: 'COpus',
  claude_haiku: 'CHaiku',
  gemini_text: 'Gemini',
  gemini_image: 'GImg',
  gemini_flash: 'GFlash',
  gemini_pro: 'GPro',
}
const formatScopeName = (scope: string): string => SCOPE_ALIASES[scope] || scope

type ModelStatusItem = { kind: 'rate_limit' | 'credits_exhausted' | 'credits_active'; model: string; reset_at: string }

const TIP = 'pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 -translate-x-1/2 rounded-[var(--surface-radius-panel)] px-3 py-2 text-center text-xs leading-relaxed text-white opacity-0 transition-opacity group-hover:opacity-100 surface-panel'

/** Port of components/account/AccountStatusIndicator.vue. */
export function AccountStatusIndicator({ account, onShowTempUnsched }: { account: Account; onShowTempUnsched?: (account: Account) => void }) {
  const { t } = useTranslation()
  const isRateLimited = !!account.rate_limit_reset_at && new Date(account.rate_limit_reset_at) > new Date()
  const isOverloaded = !!account.overload_until && new Date(account.overload_until) > new Date()
  const isTempUnschedulable = !!account.temp_unschedulable_until && new Date(account.temp_unschedulable_until) > new Date()
  const hasError = account.status === 'error'
  const activeModelStatuses: ModelStatusItem[] = (() => {
    const extra = account.extra as Record<string, unknown> | undefined
    const modelLimits = extra?.model_rate_limits as Record<string, { rate_limited_at: string; rate_limit_reset_at: string }> | undefined
    const now = new Date()
    const items: ModelStatusItem[] = []
    if (!modelLimits) return items
    const aiCreditsEntry = modelLimits['AICredits']
    const hasActiveAICredits = aiCreditsEntry && new Date(aiCreditsEntry.rate_limit_reset_at) > now
    const allowOverages = !!extra?.allow_overages
    for (const [model, info] of Object.entries(modelLimits)) {
      if (!info?.rate_limit_reset_at || !(new Date(info.rate_limit_reset_at) > now)) continue
      if (model === 'AICredits') items.push({ kind: 'credits_exhausted', model, reset_at: info.rate_limit_reset_at })
      else if (allowOverages && !hasActiveAICredits) items.push({ kind: 'credits_active', model, reset_at: info.rate_limit_reset_at })
      else items.push({ kind: 'rate_limit', model, reset_at: info.rate_limit_reset_at })
    }
    return items
  })()
  const exceeded = (used?: number | null, limit?: number | null) => typeof limit === 'number' && limit > 0 && typeof used === 'number' && used >= limit
  const isQuotaExceeded = exceeded(account.quota_used, account.quota_limit) || exceeded(account.quota_daily_used, account.quota_daily_limit) || exceeded(account.quota_weekly_used, account.quota_weekly_limit)
  const rateLimitCountdown = formatCountdown(account.rate_limit_reset_at)
  const rateLimitResumeText = rateLimitCountdown ? t('admin.accounts.status.rateLimitedAutoResume', { time: rateLimitCountdown }) : ''
  const overloadCountdown = formatCountdownWithSuffix(account.overload_until)
  const tempUnschedRecoveryText = isTempUnschedulable && account.temp_unschedulable_until ? t('admin.accounts.status.tempUnschedulableUntil', { time: formatDateTime(account.temp_unschedulable_until) }) : ''
  const statusClass = hasError ? 'badge-danger' : isTempUnschedulable ? 'badge-warning' : account.status !== 'active' ? (account.status === 'error' ? 'badge-danger' : 'badge-gray') : isQuotaExceeded ? 'badge-warning' : !account.schedulable ? 'badge-gray' : 'badge-success'
  const statusText = hasError ? t('admin.accounts.status.error') : isTempUnschedulable ? t('admin.accounts.status.tempUnschedulable') : account.status !== 'active' ? t(`admin.accounts.status.${account.status}`) : isQuotaExceeded ? t('admin.accounts.status.quotaExceeded') : !account.schedulable ? t('admin.accounts.status.paused') : t(`admin.accounts.status.${account.status}`)

  return <div className="flex items-center gap-2">
    {!hasError && isRateLimited ? <div className="flex flex-col items-center gap-1">
      <span className="badge text-xs badge-warning">{t('admin.accounts.status.rateLimited')}</span>
      <span className="text-[11px] surface-muted">{rateLimitResumeText}</span>
    </div> : !hasError && isOverloaded ? <div className="flex flex-col items-center gap-1">
      <span className="badge text-xs badge-danger">{t('admin.accounts.status.overloaded')}</span>
      <span className="text-[11px] surface-muted">{overloadCountdown}</span>
    </div> : !hasError && isTempUnschedulable ? <div className="flex flex-col items-center gap-1">
      <button type="button" className={`badge text-xs ${statusClass} cursor-pointer`} title={t('admin.accounts.status.viewTempUnschedDetails')} onClick={() => onShowTempUnsched?.(account)}>{statusText}</button>
      <span className="max-w-[180px] text-center text-[11px] leading-4 surface-muted">{tempUnschedRecoveryText}</span>
    </div> : <span className={`badge text-xs ${statusClass}`}>{statusText}</span>}

    {hasError && account.error_message && <div className="group/error relative">
      <svg className="h-4 w-4 cursor-help text-red-500 transition-colors hover:text-red-600 dark:text-red-400 dark:hover:text-red-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9 5.25h.008v.008H12v-.008z" />
      </svg>
      <div className="invisible absolute left-0 top-full z-[100] mt-1.5 min-w-[200px] max-w-[300px] rounded-[var(--surface-radius-panel)] px-3 py-2 text-xs text-white opacity-0 shadow-xl transition-all duration-200 group-hover/error:visible group-hover/error:opacity-100 surface-panel">
        <div className="whitespace-pre-wrap break-words leading-relaxed surface-muted">{account.error_message}</div>
      </div>
    </div>}

    {isRateLimited && <div className="group relative">
      <span className="inline-flex items-center gap-1 rounded bg-amber-100/[0.15] px-1.5 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
        <Icon name="exclamationTriangle" size="xs" strokeWidth={2} />429
      </span>
      <div className={`${TIP} w-56 whitespace-normal`}>{t('admin.accounts.status.rateLimitedUntil', { time: formatDateTime(account.rate_limit_reset_at) })}</div>
    </div>}

    {activeModelStatuses.length > 0 && <div className={activeModelStatuses.length <= 4 ? 'flex flex-col gap-1' : activeModelStatuses.length <= 8 ? 'columns-2 gap-x-2' : 'columns-3 gap-x-2'}>
      {activeModelStatuses.map(item => <div key={`${item.kind}-${item.model}`} className="group relative mb-1 break-inside-avoid">
        {item.kind === 'credits_exhausted' ? <span className="inline-flex items-center gap-1 rounded bg-red-100/[0.15] px-1.5 py-0.5 text-xs font-medium text-red-700 dark:bg-red-900/30 dark:text-red-400">
          <Icon name="exclamationTriangle" size="xs" strokeWidth={2} />{t('admin.accounts.status.creditsExhausted')}
          <span className="text-[10px] opacity-70">{formatCountdown(item.reset_at)}</span>
        </span> : item.kind === 'credits_active' ? <span className="inline-flex items-center gap-1 rounded bg-amber-100/[0.15] px-1.5 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
          <span>⚡</span>{formatScopeName(item.model)}
          <span className="text-[10px] opacity-70">{formatCountdown(item.reset_at)}</span>
        </span> : <span className="inline-flex items-center gap-1 rounded bg-purple-100/[0.15] px-1.5 py-0.5 text-xs font-medium text-purple-700 dark:bg-purple-900/30 dark:text-purple-400">
          <Icon name="exclamationTriangle" size="xs" strokeWidth={2} />{formatScopeName(item.model)}
          <span className="text-[10px] opacity-70">{formatCountdown(item.reset_at)}</span>
        </span>}
        <div className={`${TIP} w-max max-w-[320px] whitespace-nowrap`}>
          {item.kind === 'credits_exhausted' ? t('admin.accounts.status.creditsExhaustedUntil', { time: formatDateTimeToMinute(item.reset_at) })
            : item.kind === 'credits_active' ? t('admin.accounts.status.modelCreditOveragesUntil', { model: formatScopeName(item.model), time: formatDateTimeToMinute(item.reset_at) })
            : t('admin.accounts.status.modelRateLimitedUntil', { model: formatScopeName(item.model), time: formatDateTimeToMinute(item.reset_at) })}
        </div>
      </div>)}
    </div>}

    {isOverloaded && <div className="group relative">
      <span className="inline-flex items-center gap-1 rounded bg-red-100/[0.15] px-1.5 py-0.5 text-xs font-medium text-red-700 dark:bg-red-900/30 dark:text-red-400">
        <Icon name="exclamationTriangle" size="xs" strokeWidth={2} />529
      </span>
      <div className={`${TIP} w-56 whitespace-normal`}>{t('admin.accounts.status.overloadedUntil', { time: formatTime(account.overload_until) })}</div>
    </div>}
  </div>
}
export default AccountStatusIndicator
