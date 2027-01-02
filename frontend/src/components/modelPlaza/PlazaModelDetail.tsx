import { Fragment, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useClipboard } from '@/hooks/useClipboard'
import { useAppStore } from '@/stores/app'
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
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const { t } = useTranslation()
  const { copied, copyToClipboard } = useClipboard()
  const serverUtcOffset = useAppStore(state => state.cachedPublicSettings?.server_utc_offset)
  const [selectedGroupId, setSelectedGroupId] = useState(props.group.id)
  useEffect(() => { setSelectedGroupId(props.group.id) }, [props.show, props.group.id, props.model.name, props.model.platform])

  const current = props.offers.find(offer => offer.group.id === selectedGroupId) ?? props
  const comparisons = props.offers.map(offer => ({ offer, quote: summarizeOffer(offer) }))
  const rates = groupRates(current.group)
  const rate = modelRate(current.model, rates)
  const hasPersonalRate = !usesIndependentMediaRate(current.model, rates)
    && rates.userRateMultiplier != null && rates.userRateMultiplier !== rates.rateMultiplier
  const efforts = reasoningEffortMultipliers(current.model)
  const peakWindow = formatPeakRateWindow(current.group, serverTimezoneLabel(serverUtcOffset))
  const tiersDisabled = current.group.long_context_pricing_enabled === false && (current.model.official_pricing?.intervals?.length ?? 0) > 1
  const schedule = timePricing(current.model)
  const scheduleNote = (() => {
    if (!schedule) return ''
    const key = schedule.weekdays_only ? 'modelPlaza.table.timePricingRowHintWeekdays' : 'modelPlaza.table.timePricingRowHint'
    const periodNote = t(key, { timezone: schedule.timezone })
    return peakWindow ? periodNote + t('modelPlaza.table.timePricingRowHintPeak', {
      window: peakWindow, multiplier: current.group.peak_rate_multiplier
    }) : periodNote
  })()
  const hasVariableRate = !!(peakWindow || schedule?.periods.length)
  const hasRules = hasVariableRate || tiersDisabled || current.model.long_context_basis || efforts.length > 0

  return (
    <BaseDialog open={props.show}
      title={props.model.name}
      placement="right"
      closeOnClickOutside
      onClose={() => emit('close')}
      headerActions={<Fragment><button className="detail-copy"
        type="button"
        title={t('modelPlaza.table.copyModelId', { model: props.model.name })}
        aria-label={t('modelPlaza.table.copyModelId', { model: props.model.name })}
        onClick={() => copyToClipboard(props.model.name)}><Icon name={copied ? 'check' : 'copy'} size="sm" aria-hidden="true" /></button></Fragment>}>
      <div className="plaza-model-detail min-w-0 space-y-4">
        <header>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className={cls("inline-flex items-center gap-1.5 text-sm font-semibold", platformTextClass(current.model.platform))}>
              <PlatformIcon platform={current.model.platform as GroupPlatform} size="sm" />
              {" "}
              {platformLabel(current.model.platform)}
            </span>
            <span className="break-words text-sm font-medium">{current.group.name}</span>
            <span className="font-mono text-xs surface-muted">
              {hasPersonalRate ? <del className="mr-1">{current.group.rate_multiplier}×</del> : null}
              {rate}
              {"× "}
            </span>
            {current.group.is_exclusive ? <span className="detail-tag">{t('modelPlaza.badges.exclusive')}</span> : null}
            {current.group.subscription_type === 'subscription' ? <span className="detail-tag">{t('modelPlaza.badges.subscription')}</span> : null}
          </div>
          {current.group.description ? <p className="mt-2 break-words text-sm surface-muted">{current.group.description}</p> : null}
        </header>
        <div className="space-y-3" key={current.group.id}>
          <PlazaPriceBreakdown model={current.model}
            source="paid"
            rate={rate}
            title={hasVariableRate ? t('modelPlaza.catalog.standardPrice') : t('modelPlaza.table.paidPrice')} />
          <PlazaPriceBreakdown model={current.model} source="official" rate={1} title={t('modelPlaza.table.officialPrice')} />
          {hasRules ? <details className="billing-rules">
            <summary className="cursor-pointer text-sm font-semibold">{t('modelPlaza.catalog.billingRules')}</summary>
            <div className="mt-3 space-y-2 text-sm surface-muted">
              {peakWindow ? <p>
                {t('modelPlaza.detail.peakNote', { window: peakWindow, multiplier: current.group.peak_rate_multiplier })}
              </p> : null}
              {tiersDisabled ? <p>{t('modelPlaza.detail.longContextDisabledNote')}</p> : null}
              {current.model.long_context_basis ? <p>
                {t(current.model.long_context_basis === 'marginal' ? 'modelPlaza.table.tierHintMarginal' : 'modelPlaza.table.tierHint')}
              </p> : null}
              {efforts.map(([effort, multiplier]) => <p key={effort}>{t('modelPlaza.table.reasoningMultiplierHint', { effort, multiplier })}</p>)}
              {schedule?.periods.length ? <Fragment><p>{scheduleNote}</p>{schedule.periods.map(period => (
                <PlazaPriceBreakdown title={formatTimeWindow(period) + ' · ' + periodRate(rate, period) + '×'}
                  model={current.model}
                  rate={periodRate(rate, period)}
                  source="paid"
                  key={period.start_time} />
              ))}</Fragment> : null}
            </div>
          </details> : null}
        </div>
        {comparisons.length > 1 ? <section className="space-y-2">
          <h4 className="text-sm font-semibold">{t('modelPlaza.catalog.comparison')}</h4>
          <div className="space-y-1.5">
            {comparisons.map(({ offer, quote }) => (
              <button className="compare-offer"
                type="button"
                aria-pressed={current.group.id === offer.group.id}
                onClick={() => { setSelectedGroupId(offer.group.id) }}
                key={offer.group.id}>
                <span className="flex min-w-0 items-center justify-between gap-2">
                  <span className="break-words text-sm font-medium">{offer.group.name}</span>
                  <span className="font-mono text-xs surface-muted">{quote.rate}×</span>
                </span>
                {offer.model.pricing ? <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                  {quote.prices.map(price => <span key={price.label}><span className="surface-muted">{t(price.label)}</span>{" "}{price.value}</span>)}
                  <span className="surface-muted">{t(quote.unit)}{" "}{quote.tier}</span>
                </span> : <span className="text-xs surface-muted">{t('modelPlaza.detail.noPricing')}</span>}
              </button>
            ))}
          </div>
        </section> : null}
      </div>
    </BaseDialog>
  )
}
