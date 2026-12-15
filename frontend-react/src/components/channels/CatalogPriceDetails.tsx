// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/channels/CatalogPriceDetails.vue
import { useSetup, ref, watch, onUnmounted, nextTick, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useClipboard } from '@/lib/vueCompatServices'
import { platformTextClass } from '@/utils/platformColors'
import { catalogMoney, quotePrice, type CatalogModel } from './catalog'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import { Icon } from '@/components/common/Icon'
import CatalogRateBadge from './CatalogRateBadge'
import CatalogQuoteDetails from './CatalogQuoteDetails'
import './CatalogPriceDetails.css'

interface Props { model: CatalogModel | null; rateUnavailable: boolean 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function CatalogPriceDetails(props: Props) {
  const $s = useSetup((props: Props) => {

    const { t } = useI18n()
    const { copyToClipboard } = useClipboard()
    const openQuotes = ref(new Set<string>())
    const showAllDisclosures = ref(false)
    const copied = ref(false)
    const disclosureRefs = new Map<string, HTMLElement>()
    let copiedTimer: ReturnType<typeof setTimeout> | undefined

    const quoteKey = (quote: CatalogModel['quotes'][number]) => `${quote.group.id}:${quote.offer.offer_key}`

    function setDisclosureRef(key: string, el: Element | ComponentPublicInstance | null) {
      if (el instanceof HTMLElement) disclosureRefs.set(key, el)
      else disclosureRefs.delete(key)
    }

    function prefersReducedMotion() {
      return typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    }

    async function onCopyModel(name: string) {
      const modelKey = props.model?.key
      const ok = await copyToClipboard(name)
      if (!ok || props.model?.key !== modelKey) return
      copied.value = true
      if (copiedTimer) clearTimeout(copiedTimer)
      copiedTimer = setTimeout(() => {
        copied.value = false
      }, 1400)
    }

    function toggleAllDisclosures() {
      if (showAllDisclosures.value) {
        // Leaving show-all keeps at most one expanded comparison. Every other
        // disclosure is collapsed and its controls leave the dialog's focus loop.
        const first = openQuotes.value.values().next().value
        openQuotes.value = first ? new Set([first]) : new Set()
      }
      showAllDisclosures.value = !showAllDisclosures.value
    }

    function toggleQuote(key: string) {
      const next = new Set(openQuotes.value)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      openQuotes.value = next
    }

    async function onComparisonRowClick(quote: CatalogModel['quotes'][number]) {
      const key = quoteKey(quote)
      if (!showAllDisclosures.value) {
        if (openQuotes.value.has(key)) {
          openQuotes.value = new Set()
          return
        }
        openQuotes.value = new Set([key])
        await nextTick()
        const el = disclosureRefs.get(key)
        el?.scrollIntoView?.({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' })
        return
      }
      toggleQuote(key)
    }

    // BaseDialog owns the shared focus trap, Escape and focus restoration. Hidden
    // quotes and tiers have no mounted controls for its keyboard loop to inspect.
    watch(() => props.model?.key, () => {
      openQuotes.value = new Set()
      showAllDisclosures.value = false
      copied.value = false
      disclosureRefs.clear()
    })

    onUnmounted(() => {
      if (copiedTimer) clearTimeout(copiedTimer)
    })

    return { t, onCopyModel, toggleAllDisclosures, quoteKey, onComparisonRowClick, setDisclosureRef, toggleQuote, copied, showAllDisclosures, openQuotes }
  }, props)
  const { t, onCopyModel, toggleAllDisclosures, quoteKey, onComparisonRowClick, setDisclosureRef, toggleQuote, copied, showAllDisclosures, openQuotes } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={!!props.model}
              title={props.model?.name || t('availableChannels.catalog.details')}
              width="wide"
              closeOnClickOutside
              onClose={($event: any) => $emit('close')}>
              {props.model ? <div className="catalog-details-body min-w-0" key={props.model.key}>
                  <div className="catalog-dialog-topbar">
                    <div className="catalog-dialog-meta">
                      <span className={cls("catalog-dialog-platform-pill", platformTextClass(props.model.platform))}>
                        <PlatformIcon platform={props.model.platform} size="sm" />
                        <span>{props.model.platform}</span>
                      </span>
                      <span className="catalog-dialog-quotes-count">{t('availableChannels.catalog.groupQuotes', { count: props.model.quotes.length })}</span>
                    </div>
                    <button className={cls("catalog-copy-model btn btn-secondary shrink-0 text-xs", { 'is-copied': copied.value })}
                      type="button"
                      aria-label={t('availableChannels.catalog.copyModel', { model: props.model.name })}
                      onClick={($event: any) => onCopyModel(props.model.name)}>
                      <Icon name={copied.value ? 'check' : 'copy'} size="sm" />
                      <span>{t('common.copy')}{" ID"}</span>
                    </button>
                  </div>
                  <p className="catalog-dialog-note">{t('availableChannels.catalog.billingGroupNote')}</p>
                  {props.rateUnavailable ? <p className="text-sm text-amber-700 dark:text-amber-300">{t('availableChannels.catalog.ratesUnavailable')}</p> : null}
                  {props.model.quotes.length > 0 ? <div className="catalog-table-hint-row">
                      <p className="catalog-table-hint">
                        <strong className="catalog-table-hint-title">{t('availableChannels.catalog.quoteComparison')}</strong>
                        <span aria-hidden="true">{" · "}</span>
                        <span>{t('availableChannels.catalog.clickRowToExpand')}</span>
                      </p>
                      <button className="catalog-toggle-all-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                        type="button"
                        aria-pressed={showAllDisclosures.value}
                        onClick={toggleAllDisclosures}>
                        {showAllDisclosures.value
                  ? t('availableChannels.catalog.showSelectedOnly')
                  : t('availableChannels.catalog.showAllDisclosures', { count: props.model.quotes.length })}
                      </button>
                    </div> : null}
                  <div className="record-table-scroll record-table-dialog-scroll max-w-full overflow-x-auto rounded-lg border border-[var(--surface-edge)]"
                    tabIndex="0"
                    aria-label={t('availableChannels.catalog.quoteComparison')}>
                    <table className="record-table catalog-comparison w-full text-left text-xs surface-muted">
                      <thead className="surface-muted">
                        <tr>
                          <th className="px-3 py-2">{t('modelPlaza.filters.groupLabel')}</th>
                          <th className="px-3 py-2">{t('availableChannels.catalog.effectiveRateLabel')}</th>
                          <th className="px-3 py-2 text-right">{t('availableChannels.catalog.baseInputOrUnit')}</th>
                          <th className="px-3 py-2 text-right">{t('availableChannels.pricing.outputPrice')}</th>
                          <th className="px-3 py-2">{t('availableChannels.catalog.billingUnit')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--surface-edge)]">
                        {vFor(props.model.quotes, (quote) => (<tr className={cls("catalog-comparison-row", { 'is-selected': openQuotes.value.has(quoteKey(quote)) })}
                            onClick={($event: any) => onComparisonRowClick(quote)}
                            key={quote.offer.offer_key}>
                            <th className="min-w-28 break-words px-3 py-2 font-medium">
                              <button className="catalog-row-toggle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                                type="button"
                                aria-expanded={openQuotes.value.has(quoteKey(quote))}
                                onClick={($event: any) => { $event.stopPropagation(); onComparisonRowClick(quote) }}>
                                <svg className={cls("catalog-row-chevron", { 'is-open': openQuotes.value.has(quoteKey(quote)) })}
                                  viewBox="0 0 12 12"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="1.8"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"><path d="M4.25 2.5L7.75 6l-3.5 3.5"></path></svg>
                                <span className="min-w-0 break-words text-left">
                                  {quote.group.name}
                                  {quote.group.is_exclusive ? <span className="whitespace-nowrap text-purple-700 dark:text-purple-300">{' ' + t('availableChannels.exclusive')}</span> : null}
                                </span>
                              </button>
                            </th>
                            <td className="min-w-28 px-3 py-2"><CatalogRateBadge group={quote.group} offer={quote.offer} /></td>
                            <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">{catalogMoney(quotePrice(quote, false), 1, quote.offer.billing_unit === 'token')}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">
                              {quote.offer.billing_unit === 'token' ? catalogMoney(quotePrice(quote, true), 1, true) : '—'}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2">{t(`availableChannels.catalog.units.${quote.offer.billing_unit}`)}</td>
                          </tr>))}
                      </tbody>
                    </table>
                  </div>
                  {vFor(props.model.quotes, (quote) => (<details className="catalog-quote-disclosure min-w-0"
                      open={openQuotes.value.has(quoteKey(quote))}
                      hidden={!showAllDisclosures.value && !openQuotes.value.has(quoteKey(quote))}
                      ref={el => setDisclosureRef(quoteKey(quote), el)}
                      key={quoteKey(quote)}>
                      <summary className={cls("catalog-quote-summary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500", { 'is-open': openQuotes.value.has(quoteKey(quote)) })}
                        onClick={($event: any) => { $event.preventDefault(); toggleQuote(quoteKey(quote)) }}>
                        <span className="font-semibold">{quote.group.name}</span>
                        {openQuotes.value.has(quoteKey(quote)) ? <span className="catalog-summary-action is-open">
                            {t('availableChannels.catalog.collapseQuoteDetails')}
                            {" "}
                            <span aria-hidden="true">▲</span>
                          </span> : <span className="catalog-summary-action">{t('availableChannels.catalog.quoteDetails')}{" "}<span aria-hidden="true">▼</span></span>}
                      </summary>
                      {openQuotes.value.has(quoteKey(quote)) ? <CatalogQuoteDetails className="mt-3" group={quote.group} offer={quote.offer} rateUnavailable={props.rateUnavailable} /> : null}
                    </details>))}
                </div> : null}
            </BaseDialog>
    </>
  )
}
