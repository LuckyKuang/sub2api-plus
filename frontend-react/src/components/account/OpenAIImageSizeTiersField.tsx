/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/account/OpenAIImageSizeTiersField.vue
import { useSetup, computed, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { OPENAI_IMAGE_SIZE_TIERS, normalizeOpenAIImageSizeTiers, type OpenAIImageSizeTier } from './openaiImageSizeTiers'

interface Props {
  modelValue?: OpenAIImageSizeTier[]
  onUpdateModelValue?: (value: OpenAIImageSizeTier[]) => void
  disabled?: boolean
  hideLabel?: boolean
  testIdPrefix?: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpenAIImageSizeTiersField(props: Props) {
  const $s = useSetup((props: Props) => {


    const model = computed<OpenAIImageSizeTier[]>({ get: () => props.modelValue ?? [...OPENAI_IMAGE_SIZE_TIERS], set: value => { props.onUpdateModelValue?.(value) } })
    const { t } = useI18n()

    const isLastSelected = (tier: OpenAIImageSizeTier) => model.value.length === 1 && model.value[0] === tier

    const toggleTier = (tier: OpenAIImageSizeTier, event: Event) => {
      const input = event.target as HTMLInputElement
      if (!input.checked && isLastSelected(tier)) {
        input.checked = true
        return
      }
      const next = input.checked ? [...model.value, tier] : model.value.filter(item => item !== tier)
      model.value = normalizeOpenAIImageSizeTiers(next)
    }

    const testId = (tier: OpenAIImageSizeTier) => `${props.testIdPrefix ?? 'openai-image-size-tier'}-${tier}`

    return { t, isLastSelected, testId, model, toggleTier }
  }, props)
  const { t, isLastSelected, testId, model, toggleTier } = $s
  return (
    <>
      <div className={cls(props.className)}>
              {!props.hideLabel ? <label className="input-label mb-2 block">{t('admin.accounts.openai.imageSizeTiers')}</label> : null}
              <div className="grid grid-cols-3 gap-2">
                {vFor(OPENAI_IMAGE_SIZE_TIERS, (tier) => (<label className={cls("flex items-center gap-2 rounded-lg border border-[var(--surface-edge)] px-3 py-2 text-sm", props.disabled ? 'cursor-not-allowed' : 'cursor-pointer')}
                    title={isLastSelected(tier) ? t('admin.accounts.openai.imageSizeTiersAtLeastOne') : undefined}
                    key={tier}>
                    <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                      type="checkbox"
                      data-testid={testId(tier)}
                      checked={model.value.includes(tier)}
                      disabled={props.disabled}
                      onChange={($event: any) => toggleTier(tier, $event)} />
                    <span className="text-gray-700 dark:text-gray-200">{tier}</span>
                  </label>))}
              </div>
              <p className="input-hint">{t('admin.accounts.openai.imageSizeTiersDesc')}</p>
            </div>
    </>
  )
}
