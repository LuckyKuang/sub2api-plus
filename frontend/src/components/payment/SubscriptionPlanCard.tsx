import { useMemo, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import type { SubscriptionPlan } from '@/types/payment'
import type { UserSubscription } from '@/types'
import { cx } from '@/components/common/primitives'
import { Icon } from '@/components/common/Icon'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import { useAppStore } from '@/stores/app'
import { hasPeakRate as groupHasPeakRate, formatPeakRateWindow, serverTimezoneLabel } from '@/utils/peak-rate'
import { currencySymbol, planValiditySuffix } from '@/features/payment/paymentUtils'
import { platformBadgeLightClass, platformTextClass, platformIconClass, platformDiscountClass, platformLabel, platformPlanAccent } from '@/utils/platformColors'
import { PlanModelCatalog } from './PlanModelCatalog'
import './SubscriptionPlanCard.css'

// Limit bars all use the plan platform color; monthly is full strength and
// weekly, daily, 5h step down through opacity (see SubscriptionPlanCard.css).
const LIMIT_DEFS = [
  { key: 'monthly', field: 'monthly_limit_usd', label: 'monthlyLimit' },
  { key: 'weekly', field: 'weekly_limit_usd', label: 'weeklyLimit' },
  { key: 'daily', field: 'daily_limit_usd', label: 'dailyLimit' },
  { key: 'fiveHour', field: 'five_hour_limit_usd', label: 'fiveHourLimit' },
] as const

const MIN_BAR_RATIO = 0.03
const MODEL_SCOPE_LABELS: Record<string, string> = { claude: 'Claude', gemini_text: 'Gemini', gemini_image: 'Imagen' }

const formatRateX = (rate: number) => `${Number(rate.toPrecision(10))}x`
const formatUsd = (value: number) => `$${Number(value.toFixed(2))}`

export function SubscriptionPlanCard({ plan, activeSubscriptions, catalog, recommended, onSelect }: {
  plan: SubscriptionPlan
  activeSubscriptions?: UserSubscription[]
  catalog?: boolean
  recommended?: boolean
  onSelect: (plan: SubscriptionPlan) => void
}) {
  const { t } = useTranslation()
  const utcOffset = useAppStore(state => state.cachedPublicSettings?.server_utc_offset)
  const platform = plan.group_platform || ''
  const isRenewal = activeSubscriptions?.some(s => s.group_id === plan.group_id && s.status === 'active') ?? false
  const textClass = platformTextClass(platform)
  const planAccent = platformPlanAccent(platform)

  const discountText = (() => {
    if (!plan.original_price || plan.original_price <= 0) return ''
    const pct = Math.round((1 - plan.price / plan.original_price) * 100)
    return pct > 0 ? `-${pct}%` : ''
  })()

  // Split the validity suffix so the day count can be emphasized (e.g. 30天).
  const validityText = planValiditySuffix(plan, t)
  const validityParts = validityText.match(/^(\d+(?:[.,]\d+)?)([\s\S]*)$/)

  // Prefer the model-catalog quote; when the catalog has no priced model, fall
  // back to the group/personal multiplier the API sends. null means truly unknown.
  const rateValue = (() => {
    const modelCatalog = plan.model_catalog
    const min = modelCatalog?.models.length ? modelCatalog.rate_min : null
    const max = modelCatalog?.models.length ? modelCatalog.rate_max : null
    if (min != null && max != null && Number.isFinite(min) && Number.isFinite(max)) {
      return min === max ? formatRateX(min) : `${formatRateX(min)}–${formatRateX(max)}`
    }
    // Composite groups price per model, so a bare group multiplier would mislead.
    if (platform === 'composite') return null
    const base = plan.rate_multiplier
    return typeof base === 'number' && Number.isFinite(base) && base > 0 ? formatRateX(base) : null
  })()

  // A plan card describes the plan, not the buyer's current usage, so each bar
  // shows its limit relative to the largest limit on the card.
  const limitBars = useMemo(() => {
    const rows = LIMIT_DEFS
      .map(def => ({ def, limit: plan[def.field] }))
      .filter((row): row is { def: (typeof LIMIT_DEFS)[number]; limit: number } => typeof row.limit === 'number' && row.limit > 0)
    const largest = Math.max(0, ...rows.map(row => row.limit))
    return rows.map(({ def, limit }) => ({
      key: def.key,
      label: t(`payment.planCard.${def.label}`),
      amount: formatUsd(limit),
      width: `${Math.round(Math.min(Math.max(limit / largest, MIN_BAR_RATIO), 1) * 100)}%`,
    }))
  }, [plan, t])

  const peak = groupHasPeakRate(plan)
  const modelScopeLabels = platform === 'antigravity' && plan.supported_model_scopes?.length ? plan.supported_model_scopes.map(s => MODEL_SCOPE_LABELS[s] || s) : []

  return <div className={cx('subscription-plan-card card group relative flex min-w-0 flex-col overflow-hidden transition-all', recommended && 'subscription-plan-recommended', catalog && 'subscription-plan-catalog', 'hover:shadow-xl hover:-translate-y-0.5')}
    style={{ '--plan-platform': planAccent.base, '--plan-platform-strong': planAccent.hover } as CSSProperties}>
    {recommended && <span className="plan-recommended-badge">
      <Icon name="sparkles" size="xs" />
      <span className="plan-recommended-text">{t('payment.planCard.recommended')}</span>
    </span>}
    <div className="plan-content flex min-w-0 flex-1 flex-col">
      {/* Top strip: platform tag, plan days and the model-catalog trigger */}
      <div className="plan-top-strip">
        <span className={cx('plan-platform-tag rounded-md px-1.5 py-0.5 text-[11px] font-medium', platformBadgeLightClass(platform))}>{platformLabel(platform)}</span>
        <span className="plan-validity">
          {validityParts
            ? <><strong className="plan-validity-days">{validityParts[1]}</strong>{validityParts[2]}</>
            : validityText}
        </span>
        <PlanModelCatalog className="plan-catalog-trigger" dialog catalog={plan.model_catalog} />
      </div>

      {/* Header: name, description and the price row */}
      <div className="plan-header flex flex-col">
        <div className="min-w-0 flex-1">
          <h3 title={plan.name} className="plan-title line-clamp-1 min-w-0 break-words [overflow-wrap:anywhere] font-bold">{plan.name}</h3>
          {plan.description && <p className="plan-description surface-muted">{plan.description}</p>}
        </div>
        <div className="plan-price">
          <div className="flex items-baseline gap-1">
            <span className="text-xs surface-muted">{currencySymbol(plan.currency || 'USD')}</span>
            <NumberFlowValue value={plan.price} locales="en-US" className={cx('text-xl font-extrabold tracking-tight', textClass)} />
            {plan.currency && <span className="text-xs font-medium surface-muted">{plan.currency}</span>}
          </div>
          {plan.original_price ? <div className="plan-price-original flex items-center gap-1.5">
            <span className="text-xs line-through surface-muted">{currencySymbol(plan.currency || 'USD')}{plan.original_price}{plan.currency}</span>
            <span className={cx('rounded-md px-1 py-0.5 text-[10px] font-semibold', platformDiscountClass(platform))}>{discountText}</span>
          </div> : null}
        </div>
      </div>

      {/* Group quota info: rate tag top-left, then one labelled bar per limit */}
      <div className="plan-quota surface-subcard text-xs">
        <div className="flex items-center gap-2">
          <span className="surface-muted">{t('payment.planCard.rate')}</span>
          {rateValue
            ? <span className="rounded-md bg-primary-100 px-1.5 py-0.5 text-xs font-bold tabular-nums text-primary-700 dark:bg-primary-900/40 dark:text-primary-300">{rateValue}</span>
            : <span className="font-medium surface-muted">{t('billingRates.unknown')}</span>}
        </div>
        {peak && <div className="flex items-center justify-between gap-2">
          <span className="surface-muted">{t('payment.planCard.peakRate')}</span>
          <span className="text-right font-medium text-amber-700 dark:text-amber-300">{formatPeakRateWindow(plan, serverTimezoneLabel(utcOffset))}</span>
        </div>}
        {limitBars.map(bar => <div key={bar.key} className="space-y-1" data-limit={bar.key}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium surface-muted">{bar.label}</span>
            <span className="tabular-nums surface-muted">{bar.amount}</span>
          </div>
          <div className="relative h-1.5 overflow-hidden rounded-full bg-gray-200 dark:bg-dark-600">
            <div className="console-data-mark absolute inset-y-0 left-0 rounded-full transition-all duration-300" style={{ width: bar.width }} />
          </div>
        </div>)}
        {limitBars.length === 0 && <div className="flex items-center gap-2 rounded-lg bg-emerald-500/10 px-2 py-1">
          <span className="text-base text-emerald-600 dark:text-emerald-400">∞</span>
          <span className="font-medium text-emerald-700 dark:text-emerald-300">{t('payment.planCard.unlimited')}</span>
        </div>}
        {modelScopeLabels.length > 0 && <div className="flex items-center justify-between gap-2">
          <span className="surface-muted">{t('payment.planCard.models')}</span>
          <div className="flex flex-wrap justify-end gap-1">
            {modelScopeLabels.map(scope => <span key={scope} className="rounded-md surface-inset px-1.5 py-0.5 text-[10px] font-medium surface-muted">{scope}</span>)}
          </div>
        </div>}
      </div>

      {/* Features list (one feature per line) */}
      {plan.features?.length > 0 && <div className="plan-features space-y-1">
        {plan.features.map(feature => <div key={feature} className="flex items-start gap-1.5">
          <svg className={cx('mt-0.5 h-3.5 w-3.5 shrink-0', platformIconClass(platform))} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
          </svg>
          <span className="text-xs surface-muted">{feature}</span>
        </div>)}
      </div>}

      {/* Subscribe Button */}
      <button type="button" className="btn btn-lg plan-purchase-action mt-auto w-full text-sm font-semibold active:scale-[0.98]" onClick={() => onSelect(plan)}>
        {isRenewal ? t('payment.renewNow') : t('payment.subscribeNow')}
      </button>
    </div>
  </div>
}
