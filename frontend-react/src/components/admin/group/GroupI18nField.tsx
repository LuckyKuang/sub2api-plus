import { useRef, useState, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { useTranslation } from 'react-i18next'
import { Select } from '@/components/common/Select'
import { availableLocales } from '@/i18n'
import type { GroupI18n } from '@/types'

type ControlAttrs = InputHTMLAttributes<HTMLInputElement> & TextareaHTMLAttributes<HTMLTextAreaElement>

/** Port of components/admin/group/GroupI18nField.vue. Extra attributes land on the input control. */
export function GroupI18nField({ label, value, i18n, field, multiline = false, required = false, placeholder = '', onChange, onI18nChange, ...attrs }: {
  label: string
  /** Default content, i.e. the group's own name / description. */
  value: string
  /** Translations for every locale; this component only reads/writes `field`. */
  i18n: GroupI18n
  field: 'name' | 'description'
  multiline?: boolean
  required?: boolean
  placeholder?: string
  onChange: (value: string) => void
  onI18nChange: (value: GroupI18n) => void
} & Omit<ControlAttrs, 'value' | 'onChange' | 'required' | 'placeholder'>) {
  const { t } = useTranslation()
  // Empty string edits the default content; any other value is a locale code.
  const [activeLocale, setActiveLocale] = useState('')
  const controlRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null)

  const options = [
    { value: '', label: t('admin.groups.i18nField.default') },
    ...availableLocales.map(locale => ({
      value: locale.code as string,
      label: t(i18n[locale.code]?.[field] ? 'admin.groups.i18nField.edit' : 'admin.groups.i18nField.add', { language: locale.name }),
    })),
  ]
  const activeLocaleName = availableLocales.find(locale => locale.code === activeLocale)?.name ?? ''
  const currentValue = activeLocale ? (i18n[activeLocale]?.[field] ?? '') : value
  const currentPlaceholder = activeLocale ? t('admin.groups.i18nField.placeholder', { language: activeLocaleName }) : placeholder

  function onInput(next: string) {
    if (!activeLocale) { onChange(next); return }
    onI18nChange({ ...i18n, [activeLocale]: { ...i18n[activeLocale], [field]: next } })
  }

  function selectLocale(code: string) {
    setActiveLocale(code)
    requestAnimationFrame(() => controlRef.current?.focus())
  }

  const common = { ...attrs, ref: controlRef, className: 'input', value: currentValue, required: required && !activeLocale, placeholder: currentPlaceholder }
  return <div>
    <div className="mb-1.5 flex items-center justify-between gap-3">
      <label className="input-label mb-0">{label}</label>
      <Select value={activeLocale} options={options} searchable={false} ariaLabel={label} className="max-w-56 text-xs"
        onChange={next => selectLocale(String(next ?? ''))} data-testid="group-i18n-menu" />
    </div>
    {multiline
      ? <textarea {...common} onChange={event => onInput(event.target.value)} />
      : <input {...common} type="text" onChange={event => onInput(event.target.value)} />}
  </div>
}
