import type { SubscriptionPlan } from '@/types/payment'

type TranslateFn = (key: string) => string

/** Full duration for plan tables, using the same units as customer pricing. Port of legacy components/payment/validity.ts. */
export function planValidityLabel(
  plan: Pick<SubscriptionPlan, 'validity_days' | 'validity_unit'>,
  t: TranslateFn,
): string {
  const unit = String(plan.validity_unit || 'day').trim().toLowerCase()
  switch (unit) {
    case 'month': case 'months': return `${plan.validity_days}${t('payment.months')}`
    case 'week': case 'weeks': return `${plan.validity_days}${t('payment.weeks')}`
    default: return `${plan.validity_days}${t('payment.days')}`
  }
}
