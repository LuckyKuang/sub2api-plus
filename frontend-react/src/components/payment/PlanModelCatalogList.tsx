import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { SaleModelCatalog } from '@/types/billingRate'
import { formatBillingRate } from '@/utils/billingRate'
import { platformLabel } from '@/utils/platformColors'
import { formatDateTime } from '@/utils/format'
import CatalogQuoteDetails from '@/components/channels/CatalogQuoteDetails'

/**
 * The sale model rows shared by the inline and dialog presentations of
 * PlanModelCatalog (port of PlanModelCatalogList.vue). Rendered as a fragment so
 * the rows stay direct children of the enclosing <details> inline.
 */
export function PlanModelCatalogList({ catalog }: { catalog: SaleModelCatalog }) {
  const { t } = useTranslation()
  const [openModels, setOpenModels] = useState(() => new Set<string>())
  const catalogKey = `${catalog.policy_version}:${catalog.as_of}:${catalog.models.map(model => model.offer_key).join('|')}`
  useEffect(() => { setOpenModels(new Set()) }, [catalogKey])
  const toggleModel = (key: string) => setOpenModels(current => {
    const next = new Set(current)
    if (next.has(key)) next.delete(key); else next.add(key)
    return next
  })
  return <>
    <p className="leading-5 surface-muted">{t('billingRates.saleNote')}</p>
    {!catalog.models.length && <p className="surface-muted">{t('billingRates.noModels')}</p>}
    {catalog.models.map(model => <details key={model.offer_key} open={openModels.has(model.offer_key)} className="border-t border-[var(--surface-edge)] py-2">
      <summary className="flex min-w-0 cursor-pointer flex-wrap items-start justify-between gap-2" onClick={event => { event.preventDefault(); toggleModel(model.offer_key) }}>
        <div className="min-w-0 flex-1">
          <span className="font-medium">{platformLabel(model.platform)}</span>
          <div className="break-words font-mono [overflow-wrap:anywhere]">{model.name}</div>
          <span className="surface-muted">{t(`billingRates.units.${model.billing_unit}`, { defaultValue: model.billing_unit })}</span>
        </div>
        <div className="text-right tabular-nums">
          <strong>{model.rate_quote ? formatBillingRate(model.rate_quote.effective_multiplier) : t('billingRates.unknown')}</strong>
          {model.rate_quote && <p className="mt-1 surface-muted">{t(`billingRates.source.${model.rate_quote.source}`)}</p>}
        </div>
      </summary>
      {openModels.has(model.offer_key) ? <CatalogQuoteDetails className="mt-3" offer={model as never} rateUnavailable={!model.rate_quote} /> : null}
    </details>)}
    {catalog.as_of && <p className="surface-muted">{t('billingRates.asOf', { time: formatDateTime(catalog.as_of) })}</p>}
  </>
}
