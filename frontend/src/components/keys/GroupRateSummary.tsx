import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import type { CatalogGroup } from '@/api/channels'
import { formatBillingRate } from '@/utils/billingRate'
import { platformLabel } from '@/utils/platformColors'
import { PlanModelCatalog } from '@/components/payment/PlanModelCatalog'

interface Props { group?: CatalogGroup; loading?: boolean; failed?: boolean; compact?: boolean
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function GroupRateSummary(props: Props) {
  const { t } = useTranslation()
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const summary = props.group?.rate_summary
  const modelCatalog = { policy_version: summary?.policy_version ?? 0, as_of: summary?.as_of ?? '', models: props.group?.models ?? [], platforms: [], rate_min: null, rate_max: null }
  function range(min: number | null, max: number | null) {
    if (min == null || max == null) return t('billingRates.unknown')
    return min === max ? formatBillingRate(min) : `${formatBillingRate(min)}–${formatBillingRate(max)}`
  }

  return (
    <section className={cls("min-w-0 space-y-2 text-xs", props.className)} aria-live="polite">
      {props.loading ? <p className="surface-muted">{t('common.loading')}</p> : props.failed || !summary || summary.status === 'unavailable' ? <div className="flex flex-wrap items-center gap-2 text-amber-700 dark:text-amber-300">
        <span>{t('billingRates.unknown')}</span>
        {!props.compact ? <button className="btn btn-secondary btn-sm" type="button" onClick={() => emit('retry')}>{t('billingRates.retry')}</button> : null}
      </div> : summary.status === 'empty' ? <p className="surface-muted">{t('billingRates.noModels')}</p> : <>
        {summary.entries.map(entry => (
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
            data-rate-entry={`${entry.platform}:${entry.billing_unit}`}
            key={`${entry.platform}:${entry.billing_unit}`}>
            <strong>{platformLabel(entry.platform)}</strong>
            <span className="surface-muted">{t(`billingRates.units.${entry.billing_unit}`, entry.billing_unit)}</span>
            <span>
              {t('billingRates.platformDefault')}
              {" "}
              {entry.default_quote ? formatBillingRate(entry.default_quote.effective_multiplier) : t('billingRates.unknown')}
            </span>
            {entry.has_model_exceptions || !entry.default_quote ? <span className="surface-muted">{t('billingRates.modelRange')}{" "}{range(entry.rate_min, entry.rate_max)}</span> : null}
          </div>
        ))}
        {!props.compact ? <><p className="surface-muted">{t('billingRates.keyQuoteNote')}</p><PlanModelCatalog catalog={modelCatalog} /></> : null}
      </>}
    </section>
  )
}
