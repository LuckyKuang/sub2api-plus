import { Fragment, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import type { CatalogGroup, CatalogOffer, UserSupportedModelPricing } from '@/api/channels'
import { catalogMoney, effectivePriceRate, rateSource } from './catalog'
import CatalogRateBadge from './CatalogRateBadge'
import CatalogPriceTable from './CatalogPriceTable'

interface Props { offer: CatalogOffer; group?: CatalogGroup; rateUnavailable: boolean
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function CatalogQuoteDetails(props: Props) {
  const { t } = useTranslation()
  const [openTiers, setOpenTiers] = useState<Set<string>>(() => new Set())
  function toggleTier(name: string) {
    setOpenTiers(current => {
      const next = new Set(current)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }
  useEffect(() => { setOpenTiers(new Set()) }, [props.offer])
  const rate = effectivePriceRate(props.group, props.offer)
  const independent = rateSource(props.group, props.offer) === 'media'
  const official: UserSupportedModelPricing | null = props.offer.official_pricing ? {
    ...props.offer.official_pricing, billing_mode: 'token', image_input_price: null, image_output_price: null, per_request_price: null, intervals: props.offer.official_pricing.intervals || []
  } : null

  return (
    <section className={cls("catalog-quote min-w-0 space-y-4 rounded-lg border border-[var(--surface-edge)] p-4 text-sm surface-muted", props.className)}>
      <div>
        <div className="catalog-quote-header flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          {props.group ? <h3 className="min-w-0 break-words text-sm font-semibold [overflow-wrap:anywhere]">
            {props.group.name}
            {props.group.is_exclusive ? <span className="whitespace-nowrap text-purple-700 dark:text-purple-300">{' ' + t('availableChannels.exclusive')}</span> : null}
          </h3> : null}
          <span className="min-w-0 break-words text-xs [overflow-wrap:anywhere] surface-muted">{props.offer.source.name}</span>
          {props.group && !props.group.is_exclusive ? <span className="rounded surface-inset px-1.5 py-0.5 text-xs font-medium leading-4 surface-muted">{t('availableChannels.public')}</span> : null}
          {props.group?.subscription_type === 'subscription' ? <span className="text-xs surface-muted">{t('modelPlaza.badges.subscription')}</span> : null}
          {props.group ? <CatalogRateBadge group={props.group} offer={props.offer} /> : null}
        </div>
        {props.offer.source.description ? <p className="mt-2 break-words">{props.offer.source.description}</p> : null}
      </div>
      <p className="rounded-lg surface-inset p-3 text-xs leading-6">
        {t('availableChannels.catalog.quoteExplanation', { rate })}
        {" "}
        {t(`availableChannels.catalog.units.${props.offer.billing_unit}`)}
        {" "}
        {props.rateUnavailable ? <span className="block text-amber-600 dark:text-amber-400">{t('availableChannels.catalog.ratesUnavailable')}</span> : null}
        {independent ? <span className="block">{t('availableChannels.catalog.independentRate')}</span> : null}
      </p>
      {props.offer.rate_quote ? <p className="text-xs surface-muted">
        {props.offer.rate_quote.rate_calculation === 'override_v1'
          ? t('billingRates.legacyFactorBreakdown', { base: props.offer.rate_quote.base_multiplier, policy: props.offer.rate_quote.policy_multiplier, peak: props.offer.rate_quote.peak_multiplier })
          : t('billingRates.factorBreakdown', { base: props.offer.rate_quote.base_multiplier, platform: props.offer.rate_quote.platform_multiplier, model: props.offer.rate_quote.model_multiplier, peak: props.offer.rate_quote.peak_multiplier })}
        {" · "}
        {t('billingRates.asOf', { time: props.offer.rate_quote.as_of })}
      </p> : null}
      {props.offer.price_time_multiplier != null && props.offer.price_time_multiplier !== 1 ? <p className="text-xs surface-muted">{t('billingRates.priceTimeFactor', { factor: props.offer.price_time_multiplier })}</p> : null}
      {props.offer.pricing ? <Fragment><CatalogPriceTable pricing={props.offer.pricing} rate={rate} token={props.offer.billing_unit === 'token'} />{props.offer.pricing.intervals.length ? <p className="text-xs surface-muted">{t('availableChannels.catalog.wholeRequest')}</p> : null}{props.offer.media_tiers?.length ? <div className="flex flex-wrap gap-3">
        {props.offer.media_tiers.map(tier => (
          <div className="rounded-lg border border-[var(--surface-edge)] px-3 py-2" key={tier.label}>
            {tier.label}
            {" "}
            <strong className="ml-2 font-mono">{catalogMoney(tier.price, rate)}</strong>
            <span className="ml-1 text-xs">{t(`availableChannels.catalog.units.${tier.unit}`)}</span>
          </div>
        ))}
      </div> : null}{props.offer.billing_unit === 'second' ? <p className="text-xs">{t('availableChannels.catalog.videoSeconds')}</p> : null}{props.offer.service_tier_pricing?.length ? <div className="space-y-3">
        <h4 className="font-medium">{t('availableChannels.catalog.serviceTiers')}</h4>
        <p className="text-xs surface-muted">{t('availableChannels.catalog.serviceTierNote')}</p>
        {props.offer.service_tier_pricing.map(tier => (
          <details className="space-y-2 rounded-lg border border-[var(--surface-edge)] p-3"
            open={openTiers.has(tier.name)}
            key={tier.name}>
            <summary className="cursor-pointer font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500"
              onClick={($event: any) => { $event.preventDefault(); toggleTier(tier.name) }}>{t(`availableChannels.catalog.tiers.${tier.name}`)}</summary>
            {openTiers.has(tier.name) ? <CatalogPriceTable pricing={tier.pricing} rate={rate} /> : null}
          </details>
        ))}
      </div> : null}{Object.keys(props.offer.pricing.reasoning_effort_multipliers || {}).length ? <div>
        <h4 className="mb-2 font-medium">{t('availableChannels.catalog.reasoning')}</h4>
        {Object.entries(props.offer.pricing.reasoning_effort_multipliers || {}).map(([effort, multiplier]) => <p key={effort}>{effort}{" · "}{multiplier}×</p>)}
      </div> : null}</Fragment> : <p>
        {t(`availableChannels.catalog.reasons.${props.offer.price_reason || 'pricing_unavailable'}`)}
      </p>}
      {props.group?.peak_rate_enabled ? <div className="rounded-lg bg-amber-50/[0.15] p-3 text-xs dark:bg-amber-900/20">
        {t('availableChannels.catalog.peak', { start: props.group.peak_start, end: props.group.peak_end, timezone: props.group.peak_timezone, multiplier: props.group.peak_rate_multiplier })}
      </div> : null}
      {props.offer.time_pricing ? <div className="space-y-1 text-xs">
        <h4 className="font-medium">{t('availableChannels.catalog.timeRules')}{" · "}{props.offer.time_pricing.timezone}</h4>
        {props.offer.time_pricing.weekdays_only ? <p>{t('availableChannels.catalog.weekdays')}</p> : null}
        {props.offer.time_pricing.periods.map(period => <p key={period.start_time}>[{period.start_time}{", "}{period.end_time}{") · "}{period.multiplier}×</p>)}
      </div> : null}
      {official ? <section className="space-y-3">
        <h4 className="font-medium">{t('availableChannels.catalog.official')}</h4>
        <p className="text-xs surface-muted">{t('availableChannels.catalog.officialNote')}</p>
        <CatalogPriceTable pricing={official} />
      </section> : null}
    </section>
  )
}
