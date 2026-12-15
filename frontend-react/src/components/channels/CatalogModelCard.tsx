// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/channels/CatalogModelCard.vue
import { useSetup, ref, onUnmounted, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useClipboard } from '@/lib/vueCompatServices'
import { platformTextClass } from '@/utils/platformColors'
import { catalogRange, rateSource, type CatalogModel } from './catalog'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import { Icon } from '@/components/common/Icon'
import './CatalogModelCard.css'

interface Props { model: CatalogModel; rateUnavailable: boolean 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function CatalogModelCard(props: Props) {
  const $s = useSetup((props: Props) => {

    const { t } = useI18n()
    const { copyToClipboard } = useClipboard()
    const copied = ref(false)
    let copiedTimer: ReturnType<typeof setTimeout> | undefined

    async function onCopy() {
      const name = props.model.name
      const ok = await copyToClipboard(name)
      if (!ok || props.model.name !== name) return
      copied.value = true
      if (copiedTimer) clearTimeout(copiedTimer)
      copiedTimer = setTimeout(() => {
        copied.value = false
      }, 1400)
    }

    onUnmounted(() => {
      if (copiedTimer) clearTimeout(copiedTimer)
    })

    return { t, onCopy, copied }
  }, props)
  const { t, onCopy, copied } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <article className={cls("catalog-model-card", props.className)}>
              <div className="catalog-card-head">
                <span className={cls("catalog-platform-badge", platformTextClass(props.model.platform))} aria-hidden="true"><PlatformIcon platform={props.model.platform} size="sm" /></span>
                <div className="catalog-card-head-body">
                  <div className="catalog-card-title-row">
                    <h3 className="catalog-card-name" title={props.model.name}>{props.model.name}</h3>
                    <button className={cls("catalog-copy-model focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500", { 'is-copied': copied.value })}
                      type="button"
                      aria-label={t('availableChannels.catalog.copyModel', { model: props.model.name })}
                      onClick={onCopy}><Icon name={copied.value ? 'check' : 'copy'} size="xs" /></button>
                  </div>
                  <div className="catalog-card-sub">
                    <span className={cls("catalog-platform-label", platformTextClass(props.model.platform))}>{props.model.platform}</span>
                    {props.model.prices.length ? <Fragment><span className="catalog-sub-dot" aria-hidden="true">·</span><span>
                          {props.model.prices.length > 1
                      ? t('availableChannels.catalog.multipleUnits')
                      : t(`availableChannels.catalog.units.${props.model.prices[0]!.unit}`)}
                        </span></Fragment> : null}
                    {props.model.quotes.some(q => rateSource(q.group, q.offer) === 'personal') ? <span className="catalog-tag-chip text-emerald-700 dark:text-emerald-300">{t('availableChannels.catalog.personalRate')}</span> : null}
                    {props.model.tiered !== 'none' ? <span className="catalog-tag-chip text-blue-700 dark:text-blue-300">
                        {t(props.model.tiered === 'all' ? 'availableChannels.pricing.intervals' : 'availableChannels.catalog.someTiered')}
                      </span> : null}
                    {props.model.dynamic !== 'none' ? <span className="catalog-tag-chip text-amber-700 dark:text-amber-300">
                        {t(props.model.dynamic === 'all' ? 'availableChannels.catalog.dynamicBilling' : 'availableChannels.catalog.someDynamic')}
                      </span> : null}
                  </div>
                </div>
              </div>
              <div className="catalog-card-ledger">
                {vFor(props.model.prices, (price, index) => (<div className={cls("catalog-ledger-unit", { 'has-divider': index > 0 })} key={price.unit}>
                    {props.model.prices.length > 1 ? <p className="catalog-ledger-unit-label">{t(`availableChannels.catalog.units.${price.unit}`)}</p> : null}
                    {price.input || price.output ? <Fragment><div className="catalog-ledger-row">
                          <span className="catalog-ledger-label">
                            {t(price.unit === 'token' ? 'availableChannels.pricing.inputPrice' : 'availableChannels.catalog.unitPrice')}
                          </span>
                          <span className={cls("catalog-ledger-val font-mono tabular-nums", { 'is-muted': !price.input })}>{catalogRange(price.input, price.unit)}</span>
                        </div>{price.unit === 'token' ? <div className="catalog-ledger-row catalog-ledger-row--divided">
                            <span className="catalog-ledger-label">{t('availableChannels.pricing.outputPrice')}</span>
                            <span className={cls("catalog-ledger-val font-mono tabular-nums", { 'is-muted': !price.output })}>{catalogRange(price.output, price.unit)}</span>
                          </div> : null}</Fragment> : null}
                    {price.incomplete ? <p className="catalog-ledger-note">
                        {t(price.input || price.output ? 'availableChannels.catalog.partialUnknown' : 'availableChannels.catalog.reasons.pricing_unavailable')}
                      </p> : null}
                  </div>))}
              </div>
              {props.rateUnavailable ? <p className="catalog-card-rate-note">{t('availableChannels.catalog.referenceRange')}</p> : null}
              <div className="catalog-card-footer">
                <span className="catalog-card-quotes">
                  {t('availableChannels.catalog.quoteCount', { count: props.model.quotes.length })}
                  {props.model.quotes.some(q => q.group.is_exclusive) ? <span className="whitespace-nowrap font-medium text-purple-700 dark:text-purple-300"
                      title={t('availableChannels.catalog.exclusiveQuote')}>{' ' + t('availableChannels.exclusive')}</span> : null}
                </span>
                <button className="catalog-card-details-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                  type="button"
                  aria-label={t('availableChannels.catalog.detailsFor', { model: props.model.name })}
                  onClick={($event: any) => $emit('details', props.model)}>
                  <span>{t('availableChannels.catalog.details')}</span>
                  <span className="catalog-detail-arrow" aria-hidden="true">→</span>
                </button>
              </div>
            </article>
    </>
  )
}
