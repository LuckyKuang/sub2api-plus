import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CatalogView } from '@/types'
import { useAppStore } from '@/stores/app'
import { platformTextClass } from '@/utils/platformColors'
import { catalogRange, rateSource, type CatalogModel } from './catalog'

interface Props {
  models: CatalogModel[]
  layout: CatalogView
  unavailable: boolean
  onSelect: (model: CatalogModel) => void
}

function ModelTitle({ model, list }: { model: CatalogModel; list: boolean }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const version = useRef(0)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => {
    version.current++
    window.clearTimeout(timer.current)
  }, [])
  const copy = async () => {
    const request = ++version.current
    window.clearTimeout(timer.current)
    setCopied(false)
    try {
      await navigator.clipboard.writeText(model.name)
      if (version.current !== request) return
      setCopied(true)
      timer.current = window.setTimeout(() => setCopied(false), 1400)
    } catch {
      if (version.current === request) useAppStore.getState().showError(t('common.copyFailed'))
    }
  }
  const color = platformTextClass(model.platform)
  return <div className={list ? 'catalog-model-cell' : 'catalog-card-head'}>
    <span className={'catalog-platform-badge ' + color} aria-hidden="true">{model.platform.slice(0, 1).toUpperCase()}</span>
    <div className={list ? 'catalog-model-info' : 'catalog-card-head-body'}>
      <div className={list ? 'catalog-model-title-row' : 'catalog-card-title-row'}>
        <h3 className={list ? 'catalog-model-name' : 'catalog-card-name'} title={model.name}>{model.name}</h3>
        <button type="button" className={'catalog-copy-model' + (copied ? ' is-copied' : '')} aria-label={t('availableChannels.catalog.copyModel', { model: model.name })} onClick={() => void copy()}>
          {copied ? <span aria-label={t('common.copied')}>✓</span> : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2" /><path d="M5 16H3V3h13v2" /></svg>}
        </button>
      </div>
      <div className={list ? 'catalog-model-sub' : 'catalog-card-sub'}>
        <span className={'catalog-platform-label ' + color}>{model.platform}</span>
        {model.prices.length === 1 && <span>· {t('availableChannels.catalog.units.' + model.prices[0]!.unit)}</span>}
        {model.prices.length > 1 && <span>{t('availableChannels.catalog.multipleUnits')}</span>}
        {model.quotes.some(q => rateSource(q.group, q.offer) === 'personal') && <span className="catalog-tag-chip text-emerald-700 dark:text-emerald-300">{t('availableChannels.catalog.personalRate')}</span>}
        {model.tiered !== 'none' && <span className="catalog-tag-chip text-emerald-700 dark:text-emerald-300">{t(model.tiered === 'all' ? 'availableChannels.pricing.intervals' : 'availableChannels.catalog.someTiered')}</span>}
        {model.dynamic !== 'none' && <span className="catalog-tag-chip text-blue-700 dark:text-blue-300">{t(model.dynamic === 'all' ? 'availableChannels.catalog.dynamicBilling' : 'availableChannels.catalog.someDynamic')}</span>}
        {list && model.quotes.some(q => q.group.is_exclusive) && <span className="catalog-tag-chip text-purple-700 dark:text-purple-300">{t('availableChannels.exclusive')}</span>}
      </div>
      {list && [...new Set(model.prices.filter(price => price.incomplete).map(price =>
        price.input || price.output ? 'availableChannels.catalog.partialUnknown' : 'availableChannels.catalog.reasons.pricing_unavailable'
      ))].map(key => <p key={key} className="catalog-incomplete-note">{t(key)}</p>)}
    </div>
  </div>
}

export function CatalogResults({ models, layout, onSelect, unavailable }: Props) {
  const { t } = useTranslation()
  const detail = (model: CatalogModel) => t('availableChannels.catalog.detailsFor', { model: model.name })
  const arrow = <span className="catalog-detail-arrow" aria-hidden="true">→</span>
  if (layout === 'list') return <div className="catalog-list-wrap">
    <div className="catalog-list min-w-0" data-testid="catalog-model-list">
      <div className="catalog-dir-card">
        {unavailable && <p className="catalog-dir-notice">{t('availableChannels.catalog.referenceRange')}</p>}
        <div className="catalog-dir-header" aria-hidden="true">
          {['colModelPlatform', 'colInputPrice', 'colOutputPrice', 'colAvailableQuotes'].map((key, index) => <span key={key} className={index ? 'text-right' : ''}>{t('availableChannels.catalog.' + key)}</span>)}
        </div>
        <ol className="catalog-dir-rows">
          {models.map(model => <li key={model.key} className="catalog-list-row" data-platform={model.platform}>
            <button type="button" className="catalog-list-open" aria-haspopup="dialog" aria-label={detail(model)} onClick={() => onSelect(model)} />
            <article className="catalog-row-grid">
              <ModelTitle model={model} list />
              {(['input', 'output'] as const).map(dimension => <div key={dimension} className="catalog-price-cell">
                {model.prices.map(price => <div key={price.unit} className="catalog-price-entry">
                  <span className="catalog-mobile-price-label">{t('availableChannels.pricing.' + dimension + 'Price')}</span>
                  {model.prices.length > 1 && <span className="catalog-price-unit">{t('availableChannels.catalog.units.' + price.unit)}</span>}
                  <span className="catalog-price-val font-mono tabular-nums">{catalogRange(price[dimension], price.unit)}</span>
                </div>)}
              </div>)}
              <div className="catalog-action-cell">
                <span className="catalog-quote-pill">{t('availableChannels.catalog.quoteCountShort', { count: model.quotes.length })}</span>
                <span className="catalog-detail-cta">{t('availableChannels.catalog.details')}{arrow}</span>
              </div>
            </article>
          </li>)}
        </ol>
      </div>
    </div>
  </div>

  return <div className="catalog-grid">
    {models.map(model => <article className="catalog-model-card" key={model.key}>
      <ModelTitle model={model} list={false} />
      <div className="catalog-card-ledger">
        {model.prices.map((price, index) => <div key={price.unit} className={'catalog-ledger-unit' + (index ? ' has-divider' : '')}>
          {model.prices.length > 1 && <p className="catalog-ledger-unit-label">{t('availableChannels.catalog.units.' + price.unit)}</p>}
          {(price.input || price.output) && <>
            <div className="catalog-ledger-row">
              <span className="catalog-ledger-label">{t(price.unit === 'token' ? 'availableChannels.pricing.inputPrice' : 'availableChannels.catalog.unitPrice')}</span>
              <span className="catalog-ledger-val font-mono tabular-nums">{catalogRange(price.input, price.unit)}</span>
            </div>
            {price.unit === 'token' && <div className="catalog-ledger-row catalog-ledger-row--divided">
              <span className="catalog-ledger-label">{t('availableChannels.pricing.outputPrice')}</span>
              <span className="catalog-ledger-val font-mono tabular-nums">{catalogRange(price.output, price.unit)}</span>
            </div>}
          </>}
          {price.incomplete && <p className="catalog-ledger-note">{t(price.input || price.output ? 'availableChannels.catalog.partialUnknown' : 'availableChannels.catalog.reasons.pricing_unavailable')}</p>}
        </div>)}
      </div>
      {unavailable && <p className="catalog-card-rate-note">{t('availableChannels.catalog.referenceRange')}</p>}
      <div className="catalog-card-footer">
        <span className="catalog-card-quotes">
          {t('availableChannels.catalog.quoteCount', { count: model.quotes.length })}
          {model.quotes.some(q => q.group.is_exclusive) && <span className="text-purple-700 dark:text-purple-300"> · {t('availableChannels.exclusive')}</span>}
        </span>
        <button className="catalog-card-details-btn" type="button" aria-haspopup="dialog" aria-label={detail(model)} onClick={() => onSelect(model)}>{t('availableChannels.catalog.details')}{arrow}</button>
      </div>
    </article>)}
  </div>
}
