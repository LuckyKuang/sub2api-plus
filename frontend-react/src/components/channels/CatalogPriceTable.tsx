// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/channels/CatalogPriceTable.vue
import { useSetup, computed, useI18n, cls, vFor, withDefaults } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { UserSupportedModelPricing } from '@/api/channels'
import { catalogMoney } from './catalog'

type PriceKey = 'input_price' | 'output_price' | 'cache_write_price' | 'cache_write_1h_price' | 'cache_write_12h_price' | 'cache_read_price' | 'per_request_price' | 'image_input_price' | 'image_output_price'

interface Props { pricing: UserSupportedModelPricing; rate?: number; token?: boolean 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function CatalogPriceTable(rawProps: Props) {
  const props = withDefaults(rawProps, { rate: 1, token: true })
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()

    const columns: { key: PriceKey; label: string }[] = [
      { key: 'input_price', label: 'inputPrice' }, { key: 'output_price', label: 'outputPrice' },
      { key: 'cache_write_price', label: 'cacheWrite5mPrice' }, { key: 'cache_write_1h_price', label: 'cacheWrite1hPrice' },
      { key: 'cache_write_12h_price', label: 'cacheWrite12hPrice' },
      { key: 'cache_read_price', label: 'cacheReadPrice' }, { key: 'image_input_price', label: 'imageInputPrice' },
      { key: 'image_output_price', label: 'imageOutputPrice' }, { key: 'per_request_price', label: 'perRequestPrice' }
    ]
    const rows = computed(() => {
      const base = { label: t('availableChannels.catalog.baseTier'), pricing: props.pricing }
      return [base, ...props.pricing.intervals.map(iv => ({
        label: `(${iv.min_tokens.toLocaleString()}, ${iv.max_tokens == null ? '∞' : iv.max_tokens.toLocaleString()}]`,
        pricing: iv as Partial<Record<PriceKey, number | null>>
      }))]
    })
    const fields = computed(() => columns.filter(f => rows.value.some(r => r.pricing[f.key] != null)))

    return { t, fields, rows }
  }, props)
  const { t, fields, rows } = $s
  return (
    <>
      <div className={cls("record-table-scroll record-table-dialog-scroll max-w-full overflow-x-auto rounded-lg border border-[var(--surface-edge)]", props.className)}
              tabIndex="0"
              aria-label={t('availableChannels.catalog.prices')}>
              <table className="record-table record-table-compact w-full text-left text-xs">
                <thead className="surface-muted">
                  <tr>
                    <th className="px-3 py-2">{t('availableChannels.catalog.context')}</th>
                    {vFor(fields.value, (field) => (<th className="whitespace-nowrap px-3 py-2" key={field.key}>
                        {t(field.key === 'per_request_price' && !props.token ? 'availableChannels.catalog.unitPrice' : `availableChannels.pricing.${field.label}`)}
                      </th>))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--surface-edge)]">
                  {vFor(rows.value, (row, i) => (<tr key={i}>
                      <th className="whitespace-nowrap px-3 py-2 font-normal">{row.label}</th>
                      {vFor(fields.value, (field) => (<td className="whitespace-nowrap px-3 py-2 font-mono" key={field.key}>
                          {catalogMoney(row.pricing[field.key], props.rate, props.token && field.key !== 'per_request_price')}
                        </td>))}
                    </tr>))}
                </tbody>
              </table>
            </div>
    </>
  )
}
