// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/channels/CatalogModelList.vue
import { useSetup, ref, onUnmounted, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useClipboard } from '@/lib/vueCompatServices'
import { platformTextClass } from '@/utils/platformColors'
import { catalogRange, rateSource, type CatalogModel } from './catalog'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import { Icon } from '@/components/common/Icon'
import './CatalogModelList.css'

interface Props { models: CatalogModel[]; rateUnavailable: boolean 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function CatalogModelList(props: Props) {
  const $s = useSetup((props: Props) => {

    const { t } = useI18n()
    const { copyToClipboard } = useClipboard()
    const copiedKey = ref<string | null>(null)
    let copiedTimer: ReturnType<typeof setTimeout> | undefined

    async function onCopyModel(model: CatalogModel) {
      const key = model.key
      const ok = await copyToClipboard(model.name)
      if (!ok || !props.models.some(item => item.key === key)) return
      copiedKey.value = key
      if (copiedTimer) clearTimeout(copiedTimer)
      copiedTimer = setTimeout(() => {
        copiedKey.value = null
      }, 1400)
    }

    function hasExclusive(model: CatalogModel) {
      return model.quotes.some(q => q.group.is_exclusive)
    }

    function hasPersonalRate(model: CatalogModel) {
      return model.quotes.some(q => rateSource(q.group, q.offer) === 'personal')
    }

    function incompleteNotices(model: CatalogModel) {
      const notices = new Set<string>()
      for (const price of model.prices) {
        if (!price.incomplete) continue
        notices.add(
          t(price.input || price.output
            ? 'availableChannels.catalog.partialUnknown'
            : 'availableChannels.catalog.reasons.pricing_unavailable')
        )
      }
      return [...notices]
    }

    onUnmounted(() => {
      if (copiedTimer) clearTimeout(copiedTimer)
    })

    return { t, onCopyModel, hasExclusive, hasPersonalRate, incompleteNotices, copiedKey }
  }, props)
  const { t, onCopyModel, hasExclusive, hasPersonalRate, incompleteNotices, copiedKey } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <div className={cls("catalog-list min-w-0", props.className)} data-testid="catalog-model-list">
              <div className="catalog-dir-card">
                {props.rateUnavailable ? <p className="catalog-dir-notice">{t('availableChannels.catalog.referenceRange')}</p> : null}
                <div className="catalog-dir-header" aria-hidden="true">
                  <span>{t('availableChannels.catalog.colModelPlatform')}</span>
                  <span className="text-right">{t('availableChannels.catalog.colInputPrice')}</span>
                  <span className="text-right">{t('availableChannels.catalog.colOutputPrice')}</span>
                  <span className="text-right">{t('availableChannels.catalog.colAvailableQuotes')}</span>
                </div>
                <ol className="catalog-dir-rows">
                  {vFor(props.models, (model) => (<li className="catalog-list-row" data-platform={model.platform} key={model.key}>
                      <button className="catalog-list-open focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500"
                        type="button"
                        aria-haspopup="dialog"
                        aria-label={t('availableChannels.catalog.detailsFor', { model: model.name })}
                        onClick={($event: any) => $emit('details', model)}></button>
                      <article className="catalog-row-grid">
                        <div className="catalog-model-cell">
                          <span className={cls("catalog-platform-badge", platformTextClass(model.platform))} aria-hidden="true"><PlatformIcon platform={model.platform} size="sm" /></span>
                          <div className="catalog-model-info">
                            <div className="catalog-model-title-row">
                              <h3 className="catalog-model-name" title={model.name}>{model.name}</h3>
                              <button className={cls("catalog-copy-model focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500", { 'is-copied': copiedKey.value === model.key })}
                                type="button"
                                aria-label={t('availableChannels.catalog.copyModel', { model: model.name })}
                                onClick={($event: any) => onCopyModel(model)}><Icon name={copiedKey.value === model.key ? 'check' : 'copy'} size="xs" /></button>
                            </div>
                            <div className="catalog-model-sub">
                              <span className={cls("catalog-platform-label", platformTextClass(model.platform))}>{model.platform}</span>
                              {model.prices.length ? <Fragment><span className="catalog-sub-dot" aria-hidden="true">·</span><span>
                                    {model.prices.length > 1
                              ? t('availableChannels.catalog.multipleUnits')
                              : t(`availableChannels.catalog.units.${model.prices[0]!.unit}`)}
                                  </span></Fragment> : null}
                              {hasExclusive(model) ? <span className="catalog-tag-chip text-purple-700 dark:text-purple-300" title={t('availableChannels.catalog.exclusiveQuote')}>{t('availableChannels.exclusive')}</span> : null}
                              {hasPersonalRate(model) ? <span className="catalog-tag-chip text-emerald-700 dark:text-emerald-300">{t('availableChannels.catalog.personalRate')}</span> : null}
                              {model.tiered !== 'none' ? <span className="catalog-tag-chip text-blue-700 dark:text-blue-300">
                                  {t(model.tiered === 'all' ? 'availableChannels.pricing.intervals' : 'availableChannels.catalog.someTiered')}
                                </span> : null}
                              {model.dynamic !== 'none' ? <span className="catalog-tag-chip text-amber-700 dark:text-amber-300">
                                  {t(model.dynamic === 'all' ? 'availableChannels.catalog.dynamicBilling' : 'availableChannels.catalog.someDynamic')}
                                </span> : null}
                            </div>
                            {vFor(incompleteNotices(model), (notice) => (<p className="catalog-incomplete-note" key={notice}>{notice}</p>))}
                          </div>
                        </div>
                        <div className="catalog-price-cell">
                          {vFor(model.prices, (price) => (<div className="catalog-price-entry" key={`in-${price.unit}`}>
                              <span className="catalog-mobile-price-label">
                                {t(price.unit === 'token' ? 'availableChannels.pricing.inputPrice' : 'availableChannels.catalog.unitPrice')}
                              </span>
                              {model.prices.length > 1 ? <span className="catalog-price-unit">{t(`availableChannels.catalog.units.${price.unit}`)}</span> : null}
                              <span className={cls("catalog-price-val font-mono tabular-nums", { 'is-muted': !price.input })}>{catalogRange(price.input, price.unit)}</span>
                            </div>))}
                        </div>
                        <div className="catalog-price-cell">
                          {vFor(model.prices, (price) => (<div className="catalog-price-entry" key={`out-${price.unit}`}>
                              <span className="catalog-mobile-price-label">{t('availableChannels.pricing.outputPrice')}</span>
                              {model.prices.length > 1 ? <span className="catalog-price-unit">{t(`availableChannels.catalog.units.${price.unit}`)}</span> : null}
                              <span className={cls("catalog-price-val font-mono tabular-nums", { 'is-muted': price.unit !== 'token' || !price.output })}>{price.unit === 'token' ? catalogRange(price.output, price.unit) : '—'}</span>
                            </div>))}
                        </div>
                        <div className="catalog-action-cell">
                          <span className="catalog-quote-pill">{t('availableChannels.catalog.quoteCountShort', { count: model.quotes.length })}</span>
                          <span className="catalog-detail-cta">
                            {t('availableChannels.catalog.details')}
                            {" "}
                            <span className="catalog-detail-arrow" aria-hidden="true">→</span>
                          </span>
                        </div>
                      </article>
                    </li>))}
                </ol>
              </div>
            </div>
    </>
  )
}
