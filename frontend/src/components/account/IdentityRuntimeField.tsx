import { useTranslation } from 'react-i18next'
import { getTimezoneOptions } from '@/utils/timezones'
import { Select } from '@/components/common/Select'

interface Props { name: string; modelValue?: string; fallback?: string
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

const LANGUAGES = ['zh-CN', 'zh-TW', 'zh-HK', 'en-US', 'en-GB', 'ja-JP', 'ko-KR', 'de-DE', 'fr-FR', 'es-ES', 'it-IT', 'pt-BR', 'ru-RU', 'nl-NL', 'ar-SA', 'hi-IN', 'id-ID', 'tr-TR', 'vi-VN', 'th-TH']

export default function IdentityRuntimeField(props: Props) {
  const { t, i18n } = useTranslation()
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const kind = props.name === 'language' ? 'deepseek-language' : props.name === 'X-Client-Language' ? 'language' : ['X-Client-Timezone', 'timezone'].includes(props.name) ? 'timezone' : ''

  let values: Array<{ value: string; label: string }>
  if (kind === 'timezone') values = [...getTimezoneOptions()]
  else {
    const names = new Intl.DisplayNames([i18n.resolvedLanguage || i18n.language || 'zh'], { type: 'language' })
    values = (kind === 'deepseek-language' ? ['zh-CN', 'en-US'] : LANGUAGES).map(value => ({ value, label: `${names.of(value)} (${value})` }))
  }
  // Keep a valid previously configured language/IANA alias visible even when
  // it is absent from the browser's current catalog. Never erase it on load.
  if (kind !== 'deepseek-language' && props.modelValue && !values.some(option => option.value === props.modelValue)) values.push({ value: props.modelValue, label: props.modelValue })
  const options = [{ value: '', label: `${t('admin.settings.outboundIdentity.inherit')} (${props.fallback || t('admin.settings.outboundIdentity.effectiveGlobal')})` }, ...values]

  return kind ? <Select value={props.modelValue || ''}
      options={options}
      ariaLabel={props.name}
      searchable={kind !== 'deepseek-language'}
      onChange={($event: any) => emit('update:modelValue', String($event ?? ''))} /> : <input className="input font-mono text-sm"
      value={props.modelValue}
      placeholder={props.fallback}
      aria-label={props.name}
      onInput={($event: any) => emit('update:modelValue', ($event.target as HTMLInputElement).value)} />
}
