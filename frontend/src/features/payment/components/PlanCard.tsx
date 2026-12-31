import { useTranslation } from 'react-i18next'
import type { SubscriptionPlan, UserSubscription } from '@/types'
import type { SaleModelCatalog } from '@/types/billingRate'
import { Button } from '@/components/common/primitives'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'
import { Dialog } from '@/components/common/overlay'
import { useAppStore } from '@/stores/app'
import { planRateLabel } from '@/utils/billingRate'
import { formatPeakRateWindow, hasPeakRate, serverTimezoneLabel } from '@/utils/peak-rate'
import { platformBadgeLightClass, platformBorderClass, platformDiscountClass, platformLabel, platformTextClass } from '@/utils/platformColors'
import { currencySymbol, planValiditySuffix } from '../paymentUtils'
import { useState } from 'react'

export function PaymentMethodSelector({ methods, selected, onSelect }: { methods: Array<{ type: string; display_name?: string; fee_rate: number; available: boolean }>; selected: string; onSelect: (type: string) => void }) {
  const { t } = useTranslation()
  const icons: Record<string, string> = { alipay: alipayIcon, wxpay: wxpayIcon, stripe: stripeIcon, airwallex: airwallexIcon }
  return <fieldset><legend className="input-label mb-2">{t('payment.paymentMethod')}</legend><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-testid="payment-method-grid">
    {methods.map(method => {
      const icon = icons[method.type === 'alipay_direct' ? 'alipay' : method.type === 'wxpay_direct' ? 'wxpay' : method.type] || paymentIcon
      const label = method.display_name || t(`payment.methods.${method.type}`, { defaultValue: method.type })
      return <button key={method.type} type="button" title={label} aria-pressed={selected === method.type} disabled={!method.available} onClick={() => onSelect(method.type)} className={`flex h-[60px] min-w-0 items-center justify-center gap-2 rounded-lg border px-3 transition-all disabled:cursor-not-allowed disabled:opacity-50 ${selected === method.type ? 'border-primary-500 bg-linear-to-br from-primary-50 to-primary-100/40 shadow-md shadow-primary-500/15 dark:from-primary-950 dark:to-primary-900/40' : 'border-[var(--surface-edge)] surface-inset hover:border-primary-400'}`}>
        <img src={icon} alt="" className="h-7 w-7 shrink-0 object-contain" /><span className="min-w-0 text-left"><span className="block truncate font-semibold" data-testid="payment-method-label">{label}</span>{method.fee_rate > 0 && <span className="block text-[10px] surface-muted">{t('payment.fee')} {method.fee_rate}%</span>}</span>
      </button>
    })}
  </div></fieldset>
}
import alipayIcon from '@/assets/icons/alipay.svg'
import wxpayIcon from '@/assets/icons/wxpay.svg'
import stripeIcon from '@/assets/icons/stripe.svg'
import airwallexIcon from '@/assets/icons/airwallex.svg'
import paymentIcon from '@/assets/icons/payment.svg'

export function SubscriptionPlanCard({ plan, activeSubscriptions = [], onSelect }: { plan: SubscriptionPlan; activeSubscriptions?: UserSubscription[]; onSelect: (plan: SubscriptionPlan) => void }) {
  const { t } = useTranslation()
  const utcOffset = useAppStore(state => state.cachedPublicSettings?.server_utc_offset)
  const platform = plan.group_platform || ''
  const renewal = activeSubscriptions.some(sub => sub.group_id === plan.group_id && sub.status === 'active')
  const rate = planRateLabel(plan) ?? (plan.model_catalog?.models.length ? null : plan.rate_multiplier && plan.rate_multiplier > 0 ? `×${plan.rate_multiplier}` : null)
  const discount = plan.original_price ? Math.round((1 - plan.price / plan.original_price) * 100) : 0
  const limits = ([['monthly_limit_usd', 'monthlyLimit'], ['weekly_limit_usd', 'weeklyLimit'], ['daily_limit_usd', 'dailyLimit'], ['five_hour_limit_usd', 'fiveHourLimit']] as const).filter(([key]) => (plan[key] ?? 0) > 0)
  const largest = Math.max(0, ...limits.map(([key]) => plan[key] || 0))
  return <article className={`surface-card flex min-w-0 flex-col border bg-linear-to-br from-primary-500/[0.04] to-transparent p-3.5 ${platformBorderClass(platform)}`}>
    <div className="mb-2.5 flex items-start justify-between gap-2"><div className="min-w-0"><h3 className="line-clamp-2 min-h-10 font-bold">{plan.name}</h3>{plan.description && <p className="mt-0.5 line-clamp-2 text-xs surface-muted">{plan.description}</p>}</div><div className="shrink-0 text-right"><p className={platformTextClass(platform)}><span className="text-xs">{currencySymbol(plan.currency || 'USD')}</span><NumberFlowValue value={plan.price} locales="en-US" className="text-xl font-extrabold" /></p><p className="text-[11px] surface-muted"><span className={`badge ${platformBadgeLightClass(platform)}`}>{platformLabel(platform)}</span> / {planValiditySuffix(plan, t)}</p>{discount > 0 && <p className={`badge ${platformDiscountClass(platform)}`}>-{discount}%</p>}</div></div>
    <div className="surface-subcard mb-2.5 space-y-1.5 px-2.5 py-2 text-xs"><div className="flex gap-2"><span className="surface-muted">{t('payment.planCard.rate')}</span><span className="font-bold">{rate || t('billingRates.unknown')}</span></div>{hasPeakRate(plan) && <div className="flex justify-between gap-2"><span className="surface-muted">{t('payment.planCard.peakRate')}</span><span className="text-amber-600">{formatPeakRateWindow(plan, serverTimezoneLabel(utcOffset))}</span></div>}
      {limits.map(([key, label]) => <div key={key} data-limit={key}><div className="flex justify-between"><span className="surface-muted">{t(`payment.planCard.${label}`)}</span><span>${plan[key]}</span></div><div className="h-1.5 rounded-full bg-gray-200 dark:bg-dark-600"><div className="console-data-mark h-full rounded-full bg-primary-500" style={{ width: `${Math.max(3, Math.round(((plan[key] || 0) / largest) * 100))}%` }} /></div></div>)}
      {!limits.length && <p className="text-emerald-600">∞ {t('payment.planCard.unlimited')}</p>}
    </div>
    <PlanModelCatalog catalog={plan.model_catalog} compact />
    {plan.features?.length > 0 && <ul className="mb-2.5 space-y-1 text-xs surface-muted">{plan.features.map(feature => <li key={feature}>✓ {feature}</li>)}</ul>}
    <Button className="mt-auto w-full" onClick={() => onSelect(plan)}>{renewal ? t('payment.renewNow') : t('payment.subscribeNow')}</Button>
  </article>
}
export function PlanModelCatalog({ catalog, compact = false }: { catalog?: SaleModelCatalog; compact?: boolean }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  if (!catalog?.models.length) return null
  if (compact) return <><Button variant="ghost" size="sm" className="mb-2.5" onClick={() => setOpen(true)}>{t('payment.planCard.models')} ({catalog.models.length})</Button><Dialog open={open} onClose={() => setOpen(false)} title={t('payment.planCard.models')}><div className="space-y-2 text-sm">{catalog.models.map(model => <p key={model.offer_key}>{model.name}</p>)}</div></Dialog></>
  return <div className="surface-subcard mb-3 p-3 text-sm"><p className="font-medium">{t('payment.planCard.models')}</p>{catalog.models.map(model => <p key={model.offer_key} className="text-xs surface-muted">{model.name}</p>)}</div>
}
export function RenewalDialog({ open, plans, onClose, onSelect }: { open: boolean; plans: SubscriptionPlan[]; onClose: () => void; onSelect: (plan: SubscriptionPlan) => void }) {
  const { t } = useTranslation()
  return <Dialog open={open} onClose={onClose} title={t('payment.selectPlan')}><div className="grid gap-3 sm:grid-cols-2">{plans.map(plan => <SubscriptionPlanCard key={plan.id} plan={plan} onSelect={onSelect} />)}</div></Dialog>
}
