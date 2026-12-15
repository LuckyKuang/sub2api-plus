// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/account/IdentityRuntimeField.vue
import { useSetup, computed, useI18n } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { getTimezoneOptions } from '@/utils/timezones'
import { Select } from '@/components/common/Select'

interface Props { name: string; modelValue?: string; fallback?: string 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function IdentityRuntimeField(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t, locale } = useI18n()
    const kind = computed(() => props.name === 'language' ? 'deepseek-language' : props.name === 'X-Client-Language' ? 'language' : ['X-Client-Timezone', 'timezone'].includes(props.name) ? 'timezone' : '')
    const languages = ['zh-CN', 'zh-TW', 'zh-HK', 'en-US', 'en-GB', 'ja-JP', 'ko-KR', 'de-DE', 'fr-FR', 'es-ES', 'it-IT', 'pt-BR', 'ru-RU', 'nl-NL', 'ar-SA', 'hi-IN', 'id-ID', 'tr-TR', 'vi-VN', 'th-TH']
    const options = computed(() => {
      let values
      if (kind.value === 'timezone') values = [...getTimezoneOptions()]
      else {
        const names = new Intl.DisplayNames([locale?.value || 'en'], { type: 'language' })
        values = (kind.value === 'deepseek-language' ? ['zh-CN', 'en-US'] : languages).map(value => ({ value, label: `${names.of(value)} (${value})` }))
      }
      // Keep a valid previously configured language/IANA alias visible even when
      // it is absent from the browser's current catalog. Never erase it on load.
      if (kind.value !== 'deepseek-language' && props.modelValue && !values.some(option => option.value === props.modelValue)) values.push({ value: props.modelValue, label: props.modelValue })
      return [{ value: '', label: `${t('admin.settings.outboundIdentity.inherit')} (${props.fallback || t('admin.settings.outboundIdentity.effectiveGlobal')})` }, ...values]
    })

    return { emit, options, kind }
  }, props)
  const { emit, options, kind } = $s
  return (
    <>
      {kind.value ? <Select value={props.modelValue || ''}
                options={options.value}
                aria-label={props.name}
                searchable={kind.value !== 'deepseek-language'}
                onChange={($event: any) => emit('update:modelValue', String($event ?? ''))} /> : <input className="input font-mono text-sm"
                value={props.modelValue}
                placeholder={props.fallback}
                aria-label={props.name}
                onInput={($event: any) => emit('update:modelValue', ($event.target as HTMLInputElement).value)} />}
    </>
  )
}
