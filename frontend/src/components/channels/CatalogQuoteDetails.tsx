/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/channels/CatalogQuoteDetails.vue
import { useSetup, ref, computed, watch, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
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
  const $s = useSetup(function useSetupState(props: Props) {


    const { t } = useI18n()
    const openTiers = ref(new Set<string>())
    function toggleTier(name: string) {
      if (openTiers.value.has(name)) openTiers.value.delete(name)
      else openTiers.value.add(name)
    }
    watch(() => props.offer, () => { openTiers.value = new Set() })
    const rate = computed(() => effectivePriceRate(props.group, props.offer))
    const source = computed(() => rateSource(props.group, props.offer))
    const independent = computed(() => source.value === 'media')
    const official = computed<UserSupportedModelPricing | null>(() => props.offer.official_pricing ? {
      ...props.offer.official_pricing, billing_mode: 'token', image_input_price: null, image_output_price: null, per_request_price: null, intervals: props.offer.official_pricing.intervals || []
    } : null)

    return { t, toggleTier, rate, independent, openTiers, official }
  }, props)
  const { t, toggleTier, rate, independent, openTiers, official } = $s
  return (
    <>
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
                {t('availableChannels.catalog.quoteExplanation', { rate: rate.value })}
                {" "}
                {t(`availableChannels.catalog.units.${props.offer.billing_unit}`)}
                {" "}
                {props.rateUnavailable ? <span className="block text-amber-600 dark:text-amber-400">{t('availableChannels.catalog.ratesUnavailable')}</span> : null}
                {independent.value ? <span className="block">{t('availableChannels.catalog.independentRate')}</span> : null}
              </p>
              {props.offer.rate_quote ? <p className="text-xs surface-muted">
                  {props.offer.rate_quote.rate_calculation === 'override_v1'
                ? t('billingRates.legacyFactorBreakdown', { base: props.offer.rate_quote.base_multiplier, policy: props.offer.rate_quote.policy_multiplier, peak: props.offer.rate_quote.peak_multiplier })
                : t('billingRates.factorBreakdown', { base: props.offer.rate_quote.base_multiplier, platform: props.offer.rate_quote.platform_multiplier, model: props.offer.rate_quote.model_multiplier, peak: props.offer.rate_quote.peak_multiplier })}
                  {" · "}
                  {t('billingRates.asOf', { time: props.offer.rate_quote.as_of })}
                </p> : null}
              {props.offer.price_time_multiplier != null && props.offer.price_time_multiplier !== 1 ? <p className="text-xs surface-muted">{t('billingRates.priceTimeFactor', { factor: props.offer.price_time_multiplier })}</p> : null}
              {props.offer.pricing ? <Fragment><CatalogPriceTable pricing={props.offer.pricing} rate={rate.value} token={props.offer.billing_unit === 'token'} />{props.offer.pricing.intervals.length ? <p className="text-xs surface-muted">{t('availableChannels.catalog.wholeRequest')}</p> : null}{props.offer.media_tiers?.length ? <div className="flex flex-wrap gap-3">
                      {vFor(props.offer.media_tiers, (tier) => (<div className="rounded-lg border border-[var(--surface-edge)] px-3 py-2" key={tier.label}>
                          {tier.label}
                          {" "}
                          <strong className="ml-2 font-mono">{catalogMoney(tier.price, rate.value)}</strong>
                          <span className="ml-1 text-xs">{t(`availableChannels.catalog.units.${tier.unit}`)}</span>
                        </div>))}
                    </div> : null}{props.offer.billing_unit === 'second' ? <p className="text-xs">{t('availableChannels.catalog.videoSeconds')}</p> : null}{props.offer.service_tier_pricing?.length ? <div className="space-y-3">
                      <h4 className="font-medium">{t('availableChannels.catalog.serviceTiers')}</h4>
                      <p className="text-xs surface-muted">{t('availableChannels.catalog.serviceTierNote')}</p>
                      {vFor(props.offer.service_tier_pricing, (tier) => (<details className="space-y-2 rounded-lg border border-[var(--surface-edge)] p-3"
                          open={openTiers.value.has(tier.name)}
                          key={tier.name}>
                          <summary className="cursor-pointer font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500"
                            onClick={($event: any) => { $event.preventDefault(); toggleTier(tier.name) }}>{t(`availableChannels.catalog.tiers.${tier.name}`)}</summary>
                          {openTiers.value.has(tier.name) ? <CatalogPriceTable pricing={tier.pricing} rate={rate.value} /> : null}
                        </details>))}
                    </div> : null}{Object.keys(props.offer.pricing.reasoning_effort_multipliers || {}).length ? <div>
                      <h4 className="mb-2 font-medium">{t('availableChannels.catalog.reasoning')}</h4>
                      {vFor(props.offer.pricing.reasoning_effort_multipliers, (multiplier, effort) => (<p key={effort}>{effort}{" · "}{multiplier}×</p>))}
                    </div> : null}</Fragment> : <p>
                  {t(`availableChannels.catalog.reasons.${props.offer.price_reason || 'pricing_unavailable'}`)}
                </p>}
              {props.group?.peak_rate_enabled ? <div className="rounded-lg bg-amber-50/[0.15] p-3 text-xs dark:bg-amber-900/20">
                  {t('availableChannels.catalog.peak', { start: props.group.peak_start, end: props.group.peak_end, timezone: props.group.peak_timezone, multiplier: props.group.peak_rate_multiplier })}
                </div> : null}
              {props.offer.time_pricing ? <div className="space-y-1 text-xs">
                  <h4 className="font-medium">{t('availableChannels.catalog.timeRules')}{" · "}{props.offer.time_pricing.timezone}</h4>
                  {props.offer.time_pricing.weekdays_only ? <p>{t('availableChannels.catalog.weekdays')}</p> : null}
                  {vFor(props.offer.time_pricing.periods, (period) => (<p key={period.start_time}>[{period.start_time}{", "}{period.end_time}{") · "}{period.multiplier}×</p>))}
                </div> : null}
              {official.value ? <section className="space-y-3">
                  <h4 className="font-medium">{t('availableChannels.catalog.official')}</h4>
                  <p className="text-xs surface-muted">{t('availableChannels.catalog.officialNote')}</p>
                  <CatalogPriceTable pricing={official.value} />
                </section> : null}
            </section>
    </>
  )
}
