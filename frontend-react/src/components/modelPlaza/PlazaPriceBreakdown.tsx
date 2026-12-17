/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/modelPlaza/PlazaPriceBreakdown.vue
import { useSetup, computed, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { PlazaModel } from '@/api/modelPlaza'
import { BILLING_MODE_TOKEN } from '@/constants/channel'
import { billingMode, hasTierCachePricing, priceBands, priceUnit, requestPrice, tokenPrice, type CachePrices } from './pricing'
import './PlazaPriceBreakdown.css'

interface Props { model: PlazaModel; title: string; source: 'paid' | 'official'; rate: number 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function PlazaPriceBreakdown(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    const { t } = useI18n()
    const isToken = computed(() => props.source === 'official' || billingMode(props.model) === BILLING_MODE_TOKEN)
    const unit = computed(() => isToken.value ? 'modelPlaza.catalog.perMillion' : priceUnit(props.model))
    const bands = computed(() => priceBands(props.model, props.source).map(({ label, prices }) => {
      const primary = isToken.value
        ? [
            { name: t('modelPlaza.table.input'), value: tokenPrice(prices.input_price, props.rate) },
            { name: t('modelPlaza.table.output'), value: tokenPrice(prices.output_price, props.rate) }
          ]
        : [{ name: t('modelPlaza.catalog.price'), value: requestPrice(prices.per_request_price, props.rate) }]
      return { label, primary, cache: isToken.value ? cacheLines(prices) : [] }
    }))

    function cacheLines(prices: CachePrices) {
      const lines = []
      const writes = [
        ['5m', prices.cache_write_price],
        ['1h', prices.cache_write_1h_price],
        ['12h', prices.cache_write_12h_price]
      ] as const
      for (const [duration, value] of writes) {
        if (value != null) lines.push({ name: t('modelPlaza.catalog.cacheWriteDuration', { duration }), value: tokenPrice(value, props.rate) })
      }
      if (prices.cache_read_price != null) {
        lines.push({ name: t('modelPlaza.catalog.cacheRead'), value: tokenPrice(prices.cache_read_price, props.rate) })
      }
      return lines
    }

    const details = computed(() => {
      const tiered = bands.value.length > 1
      const parts = bands.value.map(band => ({
        label: tiered ? band.label : '',
        lines: tiered ? [...band.primary, ...band.cache] : band.cache
      }))
      const official = props.model.official_pricing
      if (props.source === 'official' && official?.intervals?.length && !hasTierCachePricing(official.intervals)) {
        parts.push({ label: t('modelPlaza.table.cache'), lines: cacheLines(official) })
      }
      return parts.filter(part => part.lines.length > 0)
    })

    return { t, unit, bands, details }
  }, props)
  const { t, unit, bands, details } = $s
  return (
    <>
      <section className={cls("price-section", props.className)}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h4 className="text-sm font-semibold">{props.title}</h4>
                {bands.value.length ? <span className="text-xs surface-muted">{t(unit.value)}</span> : null}
              </div>
              {!bands.value.length ? <p className="mt-2 text-sm surface-muted">{t('modelPlaza.detail.noPricing')}</p> : <Fragment>{bands.value[0].label ? <p className="mt-2 text-xs font-medium surface-muted">{bands.value[0].label}</p> : null}<dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
                    {vFor(bands.value[0].primary, (line) => (<div className="flex items-baseline gap-2" key={line.name}>
                        <dt className="text-xs surface-muted">{line.name}</dt>
                        <dd className="break-all text-base font-semibold tabular-nums">{line.value}</dd>
                      </div>))}
                  </dl>{details.value.length ? <details className="breakdown">
                      <summary className="cursor-pointer text-xs font-medium">{t('modelPlaza.catalog.details')}</summary>
                      {vFor(details.value, (part, index) => (<div className="mt-3" key={index}>
                          {part.label ? <p className="mb-1 text-xs font-semibold">{part.label}</p> : null}
                          <dl>
                            {vFor(part.lines, (line) => (<div className="price-line" key={line.name}>
                                <dt className="surface-muted">{line.name}</dt>
                                <dd className="break-all text-right font-medium tabular-nums">{line.value}</dd>
                              </div>))}
                          </dl>
                        </div>))}
                    </details> : null}</Fragment>}
            </section>
    </>
  )
}
