// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/views/admin/settings/PlatformPricingFallbackSettings.vue
import { useSetup, computed, useI18n, cls, vFor, withDefaults } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { listPlatforms } from '@/constants/platformCatalog'
import { getModelsByPlatform } from '@/composables/useModelWhitelist'
import type { PricingFallbackModels } from '@/api/admin/settings'
import { Select } from '@/components/common/Select'

interface Props {
  modelValue: PricingFallbackModels
  disabled?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function PlatformPricingFallbackSettings(rawProps: Props) {
  const props = withDefaults(rawProps, { disabled: false })
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const platforms = computed(() => listPlatforms())

    function modelOptions(platform: string): SelectOption[] {
      const saved = props.modelValue[platform]
      const models = new Set([
        ...(saved ? [saved] : []),
        ...getModelsByPlatform(platform),
      ])
      return [
        { value: '', label: t('admin.settings.pricingFallback.disabledPlaceholder') },
        ...[...models].map(model => ({ value: model, label: model })),
      ]
    }

    function setModel(platform: string, value: SelectOption['value']): void {
      // Keep an explicit empty string: deleting the key would restore its default.
      emit('update:modelValue', {
        ...props.modelValue,
        [platform]: typeof value === 'string' ? value.trim() : '',
      })
    }

    return { t, emit, modelOptions, setModel, platforms }
  }, props)
  const { t, emit, modelOptions, setModel, platforms } = $s
  return (
    <>
      <section className={cls("card workspace-shell", props.className)} data-testid="platform-pricing-fallback-settings">
              <div className="px-6 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t('admin.settings.pricingFallback.title')}</h2>
                    <p className="mt-1 text-sm surface-muted">{t('admin.settings.pricingFallback.description')}</p>
                  </div>
                  <button className="btn btn-secondary btn-sm shrink-0"
                    type="button"
                    disabled={props.disabled}
                    data-testid="pricing-fallback-restore"
                    onClick={($event: any) => emit('update:modelValue', {})}>{t('admin.settings.pricingFallback.restore')}</button>
                </div>
                <p className="mt-3 text-sm surface-muted" data-testid="pricing-fallback-precedence">{t('admin.settings.pricingFallback.precedence')}</p>
              </div>
              <div className="space-y-4 px-6 pb-6">
                <p className="text-xs surface-muted" id="pricing-fallback-model-hint">{t('admin.settings.pricingFallback.modelHint')}</p>
                {Object.keys(props.modelValue).length === 0 ? <p className="text-sm surface-muted" data-testid="pricing-fallback-defaults-pending" role="status">{t('admin.settings.pricingFallback.defaultsPending')}</p> : null}
                <div className="grid min-w-0 gap-4 md:grid-cols-2">
                  {vFor(platforms.value, (platform) => (<div className="min-w-0" data-pricing-fallback-platform={platform.id} key={platform.id}>
                      <label className="mb-2 block text-sm font-medium" htmlFor={`pricing-fallback-model-${platform.id}`}>{platform.display_name}</label>
                      <Select id={`pricing-fallback-model-${platform.id}`}
                        value={props.modelValue[platform.id] ?? null}
                        options={modelOptions(platform.id)}
                        placeholder={t(props.modelValue[platform.id] === ''
                    ? 'admin.settings.pricingFallback.disabledPlaceholder'
                    : 'admin.settings.pricingFallback.inherit')}
                        searchPlaceholder={t('admin.settings.pricingFallback.searchPlaceholder')}
                        creatablePrefix={t('admin.settings.pricingFallback.useModel')}
                        aria-label={t('admin.settings.pricingFallback.modelLabel', { platform: platform.display_name })}
                        aria-describedby="pricing-fallback-model-hint"
                        disabled={props.disabled}
                        searchable
                        creatable
                        clearable
                        onChange={($event: any) => setModel(platform.id, $event)} />
                      {props.modelValue[platform.id] === '' ? <p className="mt-1.5 text-xs surface-muted" data-testid="pricing-fallback-disabled">{t('admin.settings.pricingFallback.disabled')}</p> : null}
                    </div>))}
                </div>
              </div>
            </section>
    </>
  )
}
