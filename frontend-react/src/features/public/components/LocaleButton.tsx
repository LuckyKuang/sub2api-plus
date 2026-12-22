import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Select } from '@/components/common/Select'
import { availableLocales, getLocale, setLocale } from '@/i18n'

const options = availableLocales.map(({ code, name }) => ({
  value: code,
  label: (code === 'zh' ? '🇨🇳 ' : '🇺🇸 ') + name,
}))

export function LocaleButton() {
  useTranslation()
  const [switching, setSwitching] = useState(false)
  const locale = getLocale()
  return <Select value={locale} options={options} searchable={false} disabled={switching}
    ariaLabel={availableLocales.find(item => item.code === locale)?.name}
    className="w-auto max-w-32" triggerClass="py-1.5 text-xs"
    onChange={value => {
      if (value === locale || switching) return
      setSwitching(true)
      void setLocale(String(value)).finally(() => setSwitching(false))
    }} />
}
