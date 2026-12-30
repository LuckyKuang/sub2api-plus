import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useClipboard } from '@/hooks/useClipboard'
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
  const { t } = useTranslation()
  const { copyToClipboard } = useClipboard()
  const [copied, setCopied] = useState(false)
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

  async function onCopy() {
    const name = props.model.name
    const ok = await copyToClipboard(name)
    if (!ok || propsRef.current.model.name !== name) return
    setCopied(true)
    if (copiedTimer.current) clearTimeout(copiedTimer.current)
    copiedTimer.current = setTimeout(() => {
      setCopied(false)
    }, 1400)
  }

  useEffect(() => () => {
    if (copiedTimer.current) clearTimeout(copiedTimer.current)
  }, [])

  return (
    <article className={cls("catalog-model-card", props.className)}>
      <div className="catalog-card-head">
        <span className={cls("catalog-platform-badge", platformTextClass(props.model.platform))} aria-hidden="true"><PlatformIcon platform={props.model.platform} size="sm" /></span>
        <div className="catalog-card-head-body">
          <div className="catalog-card-title-row">
            <h3 className="catalog-card-name" title={props.model.name}>{props.model.name}</h3>
            <button className={cls("catalog-copy-model focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500", { 'is-copied': copied })}
              type="button"
              aria-label={t('availableChannels.catalog.copyModel', { model: props.model.name })}
              onClick={onCopy}><Icon name={copied ? 'check' : 'copy'} size="xs" /></button>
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
        {props.model.prices.map((price, index) => (
          <div className={cls("catalog-ledger-unit", { 'has-divider': index > 0 })} key={price.unit}>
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
          </div>
        ))}
      </div>
      {props.rateUnavailable ? <p className="catalog-card-rate-note">{t('availableChannels.catalog.referenceRange')}</p> : null}
      <div className="catalog-card-footer">
        <span className="catalog-card-quotes">
          {t('availableChannels.catalog.quoteCount', { count: props.model.quotes.length })}
          {props.model.quotes.some(q => q.group.is_exclusive) ? <span className="whitespace-nowrap font-medium text-purple-700 dark:text-purple-300"
            title={t('availableChannels.catalog.exclusiveQuote')}>{' ' + t('availableChannels.exclusive')}</span> : null}
        </span>
        <button className="catalog-card-details-btn focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500"
          type="button"
          aria-label={t('availableChannels.catalog.detailsFor', { model: props.model.name })}
          onClick={() => emit('details', props.model)}>
          <span>{t('availableChannels.catalog.details')}</span>
          <span className="catalog-detail-arrow" aria-hidden="true">→</span>
        </button>
      </div>
    </article>
  )
}
