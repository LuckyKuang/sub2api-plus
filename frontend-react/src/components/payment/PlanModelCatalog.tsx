import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { SaleModelCatalog } from '@/types/billingRate'
import { Dialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import { PlanModelCatalogList } from './PlanModelCatalogList'

/**
 * Port of frontend components/payment/PlanModelCatalog.vue. Purchase cards open
 * the summary in a dialog that points to the full list on available channels;
 * other hosts (already inside a dialog or checkout panel) keep the inline
 * disclosure.
 */
export function PlanModelCatalog({ catalog, dialog, className }: { catalog?: SaleModelCatalog; dialog?: boolean; className?: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  if (!catalog) return null
  if (dialog) {
    return <div className={className}>
      <button type="button" className="btn btn-secondary w-full justify-between text-xs" onClick={() => setOpen(true)}>
        <span>{t('billingRates.models')} · {catalog.models.length}</span>
        <Icon name="chevronRight" size="sm" />
      </button>
      <Dialog open={open} title={t('billingRates.models')} width="wide" onClose={() => setOpen(false)}
        footer={<div className="flex justify-end gap-2">
          <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>{t('common.close')}</button>
          <button type="button" className="btn btn-primary" onClick={() => { setOpen(false); navigate('/available-channels') }}>{t('billingRates.viewAvailableChannels')}</button>
        </div>}>
        <div className="space-y-3 text-xs">
          <p className="surface-subcard px-3 py-2 leading-5 surface-muted">{t('billingRates.catalogDialogHint')}</p>
          <PlanModelCatalogList catalog={catalog} />
        </div>
      </Dialog>
    </div>
  }
  return <details className={`surface-subcard space-y-3 p-3 text-xs${className ? ` ${className}` : ''}`}>
    <summary className="cursor-pointer font-medium">{t('billingRates.models')} · {catalog.models.length}</summary>
    <PlanModelCatalogList catalog={catalog} />
  </details>
}
