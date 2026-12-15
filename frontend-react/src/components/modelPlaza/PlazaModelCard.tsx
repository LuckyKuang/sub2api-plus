/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/modelPlaza/PlazaModelCard.vue
import { useSetup, computed, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useClipboard } from '@/lib/vueCompatServices'
import { platformBadgeLightClass, platformLabel } from '@/utils/platformColors'
import type { GroupPlatform } from '@/types'
import type { ModelPlazaGroup, PlazaModel } from '@/api/modelPlaza'
import { BILLING_MODE_TOKEN } from '@/constants/channel'
import { billingMode, summarizeOffer, timePricing } from './pricing'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import { Icon } from '@/components/common/Icon'
import './PlazaModelCard.css'

interface Props { model: PlazaModel; group: ModelPlazaGroup; groupCount: number 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function PlazaModelCard(props: Props) {
  const $s = useSetup((props: Props) => {
    const { t } = useI18n()
    const { copied, copyToClipboard } = useClipboard()
    const actionLabel = computed(() => props.groupCount > 1
      ? t('modelPlaza.catalog.compareGroups', { count: props.groupCount })
      : t('modelPlaza.catalog.details'))
    const quote = computed(() => summarizeOffer(props))

    return { t, copyToClipboard, copied, actionLabel, quote }
  }, props)
  const { t, copyToClipboard, copied, actionLabel, quote } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <article className={cls("plaza-model-card", props.className)}>
              <header className="flex min-w-0 items-start gap-2.5">
                <span className={cls("model-mark", platformBadgeLightClass(props.model.platform))} title={platformLabel(props.model.platform)}>
                  <PlatformIcon platform={props.model.platform as GroupPlatform} size="md" />
                  <span className="sr-only">{platformLabel(props.model.platform)}</span>
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="model-name">
                    <button className="open-model"
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={props.model.name + ' · ' + actionLabel.value}
                      onClick={($event: any) => $emit('open')}>{props.model.name}</button>
                  </h3>
                  <p className="mt-0.5 break-words text-xs surface-muted">
                    {props.group.name}
                    {" "}
                    <span className="ml-1 whitespace-nowrap font-mono">{quote.value.rate}×</span>
                  </p>
                </div>
                <button className="model-copy"
                  type="button"
                  title={t('modelPlaza.table.copyModelId', { model: props.model.name })}
                  aria-label={t('modelPlaza.table.copyModelId', { model: props.model.name })}
                  onClick={($event: any) => copyToClipboard(props.model.name)}><Icon name={copied.value ? 'check' : 'copy'} size="sm" aria-hidden="true" /></button>
              </header>
              <div className="model-prices">
                {!props.model.pricing ? <p className="text-[13px] surface-muted">{t('modelPlaza.detail.noPricing')}</p> : <Fragment><dl className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                      {vFor(quote.value.prices, (price) => (<div className="flex items-baseline gap-1.5" key={price.label}>
                          <dt className="text-xs surface-muted">{t(price.label)}</dt>
                          <dd className="price-number">{price.value}</dd>
                        </div>))}
                    </dl><p className="mt-1 flex flex-wrap gap-x-2 text-[11px] surface-muted">
                      <span>
                        {billingMode(props.model) === BILLING_MODE_TOKEN ? <Fragment>{t('modelPlaza.catalog.paid')}{" · "}</Fragment> : null}
                        {t(quote.value.unit)}
                      </span>
                      {quote.value.tier ? <span>{quote.value.tier}</span> : null}
                      {props.group.peak_rate_enabled || timePricing(props.model)?.periods.length ? <span>{t('modelPlaza.catalog.standardPrice')}</span> : null}
                    </p></Fragment>}
              </div>
              <footer className="flex items-center justify-between gap-2 text-xs font-medium"><span>{actionLabel.value}</span><Icon name="arrowRight" size="sm" aria-hidden="true" /></footer>
            </article>
    </>
  )
}
