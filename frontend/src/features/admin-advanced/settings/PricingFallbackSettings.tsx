import { useTranslation } from 'react-i18next'
import { listPlatforms } from '@/constants/platformCatalog'
import { Button } from '@/components/common/primitives'
import type { SelectOption } from '@/components/common/Select'
import { Select } from '../controls'

export type PricingFallbackModels = Record<string, string>

/** Missing = project default; explicit empty string = disabled. Never delete keys to clear. */
export function pricingFallbackOptions(value: string | undefined, t: (key: string) => string): SelectOption[] {
  return [
    { value: '', label: t('admin.settings.pricingFallback.disabledPlaceholder') },
    ...(value ? [{ value, label: value }] : []),
  ]
}

export default function PricingFallbackSettings({ value, onChange, disabled = false }: { value: PricingFallbackModels; onChange: (value: PricingFallbackModels) => void; disabled?: boolean }) {
  const { t } = useTranslation()
  const platforms = new Map(listPlatforms().map(platform => [platform.id, platform.display_name]))
  for (const key of Object.keys(value)) if (!platforms.has(key)) platforms.set(key, key)
  const set = (platform: string, model: string) => onChange({ ...value, [platform]: model.trim() })
  return <section className="card workspace-shell" data-testid="platform-pricing-fallback-settings">
    <div className="section-head"><div className="card-header-stack"><h2 className="text-lg font-semibold">{t('admin.settings.pricingFallback.title')}</h2><p className="text-sm surface-muted">{t('admin.settings.pricingFallback.description')}</p></div><Button variant="secondary" disabled={disabled} data-testid="pricing-fallback-restore" onClick={() => onChange({})}>{t('admin.settings.pricingFallback.restore')}</Button></div>
    <div className="section-body space-y-4">
    <p className="text-sm surface-muted" data-testid="pricing-fallback-precedence">{t('admin.settings.pricingFallback.precedence')}</p>
    <p className="text-xs surface-muted" id="pricing-fallback-model-hint">{t('admin.settings.pricingFallback.modelHint')}</p>
    {Object.keys(value).length === 0 && <p role="status" className="text-sm surface-muted" data-testid="pricing-fallback-defaults-pending">{t('admin.settings.pricingFallback.defaultsPending')}</p>}
    <div className="grid gap-4 md:grid-cols-2">{[...platforms].map(([platform, name]) => {
      const model = value[platform]
      const options = pricingFallbackOptions(model, t)
      return <div key={platform} data-pricing-fallback-platform={platform}><Select ariaLabel={t('admin.settings.pricingFallback.modelLabel', { platform: name })} ariaDescribedby="pricing-fallback-model-hint" value={model ?? null} options={options} placeholder={t(model === '' ? 'admin.settings.pricingFallback.disabledPlaceholder' : 'admin.settings.pricingFallback.inherit')} searchPlaceholder={t('admin.settings.pricingFallback.searchPlaceholder')} creatablePrefix={t('admin.settings.pricingFallback.useModel')} searchable creatable clearable disabled={disabled} onChange={selected => set(platform, String(selected ?? ''))} />{model === '' && <p className="mt-1 text-xs surface-muted" data-testid="pricing-fallback-disabled">{t('admin.settings.pricingFallback.disabled')}</p>}</div>
    })}</div>
    </div>
  </section>
}
