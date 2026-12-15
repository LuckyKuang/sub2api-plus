/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/modelPlaza/PlazaModelDetail.vue
import { useSetup, ref, computed, watch, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useClipboard } from '@/lib/vueCompatServices'
import { useAppStore } from '@/lib/vueCompatServices'
import type { GroupPlatform } from '@/types'
import type { ModelPlazaGroup, PlazaModel } from '@/api/modelPlaza'
import { platformLabel, platformTextClass } from '@/utils/platformColors'
import { formatPeakRateWindow, serverTimezoneLabel } from '@/utils/peak-rate'
import { formatTimeWindow, groupRates, modelRate, periodRate, reasoningEffortMultipliers, summarizeOffer, timePricing, usesIndependentMediaRate, type PlazaOffer } from './pricing'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import PlazaPriceBreakdown from './PlazaPriceBreakdown'
import './PlazaModelDetail.css'

interface Props { group: ModelPlazaGroup; model: PlazaModel; offers: PlazaOffer[]; show: boolean 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function PlazaModelDetail(props: Props) {
  const $s = useSetup((props: Props) => {
    const { t } = useI18n()
    const { copied, copyToClipboard } = useClipboard()
    const appStore = useAppStore()
    const selectedGroupId = ref(props.group.id)
    watch(() => [props.show, props.group.id, props.model.name, props.model.platform], () => { selectedGroupId.value = props.group.id })
    const current = computed(() => props.offers.find(offer => offer.group.id === selectedGroupId.value) ?? props)
    const comparisons = computed(() => props.offers.map(offer => ({ offer, quote: summarizeOffer(offer) })))
    const rates = computed(() => groupRates(current.value.group))
    const rate = computed(() => modelRate(current.value.model, rates.value))
    const hasPersonalRate = computed(() => !usesIndependentMediaRate(current.value.model, rates.value)
      && rates.value.userRateMultiplier != null && rates.value.userRateMultiplier !== rates.value.rateMultiplier)
    const efforts = computed(() => reasoningEffortMultipliers(current.value.model))
    const peakWindow = computed(() => formatPeakRateWindow(current.value.group, serverTimezoneLabel(appStore.cachedPublicSettings?.server_utc_offset)))
    const tiersDisabled = computed(() => current.value.group.long_context_pricing_enabled === false && (current.value.model.official_pricing?.intervals?.length ?? 0) > 1)
    const schedule = computed(() => timePricing(current.value.model))
    const scheduleNote = computed(() => {
      if (!schedule.value) return ''
      const key = schedule.value.weekdays_only ? 'modelPlaza.table.timePricingRowHintWeekdays' : 'modelPlaza.table.timePricingRowHint'
      const periodNote = t(key, { timezone: schedule.value.timezone })
      return peakWindow.value ? periodNote + t('modelPlaza.table.timePricingRowHintPeak', {
        window: peakWindow.value, multiplier: current.value.group.peak_rate_multiplier
      }) : periodNote
    })
    const hasVariableRate = computed(() => !!(peakWindow.value || schedule.value?.periods.length))
    const hasRules = computed(() => hasVariableRate.value || tiersDisabled.value || current.value.model.long_context_basis || efforts.value.length)

    return { t, copyToClipboard, copied, current, hasPersonalRate, rate, hasVariableRate, peakWindow, tiersDisabled, efforts, scheduleNote, schedule, hasRules, comparisons, selectedGroupId }
  }, props)
  const { t, copyToClipboard, copied, current, hasPersonalRate, rate, hasVariableRate, peakWindow, tiersDisabled, efforts, scheduleNote, schedule, hasRules, comparisons, selectedGroupId } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={props.model.name}
              placement="right"
              closeOnClickOutside
              onClose={($event: any) => $emit('close')}
              headerActions={<Fragment><button className="detail-copy"
                  type="button"
                  title={t('modelPlaza.table.copyModelId', { model: props.model.name })}
                  aria-label={t('modelPlaza.table.copyModelId', { model: props.model.name })}
                  onClick={($event: any) => copyToClipboard(props.model.name)}><Icon name={copied.value ? 'check' : 'copy'} size="sm" aria-hidden="true" /></button></Fragment>}>
              <div className="plaza-model-detail min-w-0 space-y-4">
                <header>
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className={cls("inline-flex items-center gap-1.5 text-sm font-semibold", platformTextClass(current.value.model.platform))}>
                      <PlatformIcon platform={current.value.model.platform as GroupPlatform} size="sm" />
                      {" "}
                      {platformLabel(current.value.model.platform)}
                    </span>
                    <span className="break-words text-sm font-medium">{current.value.group.name}</span>
                    <span className="font-mono text-xs surface-muted">
                      {hasPersonalRate.value ? <del className="mr-1">{current.value.group.rate_multiplier}×</del> : null}
                      {rate.value}
                      {"× "}
                    </span>
                    {current.value.group.is_exclusive ? <span className="detail-tag">{t('modelPlaza.badges.exclusive')}</span> : null}
                    {current.value.group.subscription_type === 'subscription' ? <span className="detail-tag">{t('modelPlaza.badges.subscription')}</span> : null}
                  </div>
                  {current.value.group.description ? <p className="mt-2 break-words text-sm surface-muted">{current.value.group.description}</p> : null}
                </header>
                <div className="space-y-3" key={current.value.group.id}>
                  <PlazaPriceBreakdown model={current.value.model}
                    source="paid"
                    rate={rate.value}
                    title={hasVariableRate.value ? t('modelPlaza.catalog.standardPrice') : t('modelPlaza.table.paidPrice')} />
                  <PlazaPriceBreakdown model={current.value.model} source="official" rate={1} title={t('modelPlaza.table.officialPrice')} />
                  {hasRules.value ? <details className="billing-rules">
                      <summary className="cursor-pointer text-sm font-semibold">{t('modelPlaza.catalog.billingRules')}</summary>
                      <div className="mt-3 space-y-2 text-sm surface-muted">
                        {peakWindow.value ? <p>
                            {t('modelPlaza.detail.peakNote', { window: peakWindow.value, multiplier: current.value.group.peak_rate_multiplier })}
                          </p> : null}
                        {tiersDisabled.value ? <p>{t('modelPlaza.detail.longContextDisabledNote')}</p> : null}
                        {current.value.model.long_context_basis ? <p>
                            {t(current.value.model.long_context_basis === 'marginal' ? 'modelPlaza.table.tierHintMarginal' : 'modelPlaza.table.tierHint')}
                          </p> : null}
                        {vFor(efforts.value, ([effort, multiplier]) => (<p key={effort}>{t('modelPlaza.table.reasoningMultiplierHint', { effort, multiplier })}</p>))}
                        {schedule.value?.periods.length ? <Fragment><p>{scheduleNote.value}</p>{vFor(schedule.value.periods, (period) => (<PlazaPriceBreakdown title={formatTimeWindow(period) + ' · ' + periodRate(rate.value, period) + '×'}
                                model={current.value.model}
                                rate={periodRate(rate.value, period)}
                                source="paid"
                                key={period.start_time} />))}</Fragment> : null}
                      </div>
                    </details> : null}
                </div>
                {comparisons.value.length > 1 ? <section className="space-y-2">
                    <h4 className="text-sm font-semibold">{t('modelPlaza.catalog.comparison')}</h4>
                    <div className="space-y-1.5">
                      {vFor(comparisons.value, ({ offer, quote }) => (<button className="compare-offer"
                          type="button"
                          aria-pressed={current.value.group.id === offer.group.id}
                          onClick={($event: any) => selectedGroupId.value = offer.group.id}
                          key={offer.group.id}>
                          <span className="flex min-w-0 items-center justify-between gap-2">
                            <span className="break-words text-sm font-medium">{offer.group.name}</span>
                            <span className="font-mono text-xs surface-muted">{quote.rate}×</span>
                          </span>
                          {offer.model.pricing ? <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                              {vFor(quote.prices, (price) => (<span key={price.label}><span className="surface-muted">{t(price.label)}</span>{" "}{price.value}</span>))}
                              <span className="surface-muted">{t(quote.unit)}{" "}{quote.tier}</span>
                            </span> : <span className="text-xs surface-muted">{t('modelPlaza.detail.noPricing')}</span>}
                        </button>))}
                    </div>
                  </section> : null}
              </div>
            </BaseDialog>
    </>
  )
}
