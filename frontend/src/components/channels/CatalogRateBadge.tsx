import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import type { CatalogGroup, CatalogOffer } from '@/api/channels'
import { effectiveRate, rateSource } from './catalog'

interface Props { group: CatalogGroup; offer: CatalogOffer
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function CatalogRateBadge(props: Props) {
  const { t } = useTranslation()
  const rate = effectiveRate(props.group, props.offer)
  const source = rateSource(props.group, props.offer)

  return (
    <div className={cls("flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1", props.className)}>
      <strong className={cls("catalog-effective-rate rounded px-1.5 py-0.5 text-xs font-semibold leading-4", source === 'personal' ? 'bg-emerald-100/[0.15] text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300' : source === 'media' ? 'bg-cyan-100/[0.15] text-cyan-800 dark:bg-cyan-900/30 dark:text-cyan-300' : 'bg-blue-100/[0.15] text-blue-800 dark:bg-blue-900/30 dark:text-blue-300')}>
        {Number.isFinite(rate) ? t(`availableChannels.catalog.rateLabels.${source}`, { rate }) : t('billingRates.unknown')}
      </strong>
      {source !== 'group' ? <span className="text-xs surface-muted">{t('availableChannels.catalog.defaultRate', { rate: props.group.rate_multiplier })}</span> : null}
      {source === 'media' && props.group.user_rate_multiplier != null ? <span className="text-xs surface-muted">
        {t('availableChannels.catalog.overriddenPersonalRate', { rate: props.group.user_rate_multiplier })}
      </span> : null}
      {props.offer.rate_quote && props.offer.rate_quote.rate_calculation !== 'override_v1' ? <span className="text-xs surface-muted">
        {t('billingRates.policyFactors', { platform: props.offer.rate_quote.platform_multiplier, model: props.offer.rate_quote.model_multiplier })}
      </span> : props.offer.rate_quote && props.offer.rate_quote.source !== 'default' ? <span className="text-xs surface-muted">
        {t(`billingRates.source.${props.offer.rate_quote.source}`)}
        {" ×"}
        {props.offer.rate_quote.policy_multiplier}
      </span> : null}
    </div>
  )
}
