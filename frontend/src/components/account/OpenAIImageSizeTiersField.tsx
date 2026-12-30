import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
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
  const { t } = useTranslation()
  const model = props.modelValue ?? [...OPENAI_IMAGE_SIZE_TIERS]

  const isLastSelected = (tier: OpenAIImageSizeTier) => model.length === 1 && model[0] === tier

  const toggleTier = (tier: OpenAIImageSizeTier, event: Event) => {
    const input = event.target as HTMLInputElement
    if (!input.checked && isLastSelected(tier)) {
      input.checked = true
      return
    }
    const next = input.checked ? [...model, tier] : model.filter(item => item !== tier)
    props.onUpdateModelValue?.(normalizeOpenAIImageSizeTiers(next))
  }

  const testId = (tier: OpenAIImageSizeTier) => `${props.testIdPrefix ?? 'openai-image-size-tier'}-${tier}`

  return (
    <div className={cls(props.className)}>
      {!props.hideLabel ? <label className="input-label mb-2 block">{t('admin.accounts.openai.imageSizeTiers')}</label> : null}
      <div className="grid grid-cols-3 gap-2">
        {OPENAI_IMAGE_SIZE_TIERS.map(tier => (
          <label className={cls("flex items-center gap-2 rounded-lg border border-[var(--surface-edge)] px-3 py-2 text-sm", props.disabled ? 'cursor-not-allowed' : 'cursor-pointer')}
            title={isLastSelected(tier) ? t('admin.accounts.openai.imageSizeTiersAtLeastOne') : undefined}
            key={tier}>
            <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
              type="checkbox"
              data-testid={testId(tier)}
              checked={model.includes(tier)}
              disabled={props.disabled}
              onChange={($event: any) => toggleTier(tier, $event)} />
            <span className="text-gray-700 dark:text-gray-200">{tier}</span>
          </label>
        ))}
      </div>
      <p className="input-hint">{t('admin.accounts.openai.imageSizeTiersDesc')}</p>
    </div>
  )
}
