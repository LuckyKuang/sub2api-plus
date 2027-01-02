import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import { cx } from '@/components/common/primitives'

export function PasswordInput({ id, label, value, onChange, autoComplete = 'current-password', disabled, required = true, invalid, minLength, placeholder, hint }: {
  id: string; label: string; value: string; onChange(value: string): void; autoComplete?: string; disabled?: boolean; required?: boolean; invalid?: boolean; minLength?: number; placeholder?: string; hint?: string
}) {
  const { t } = useTranslation()
  const [visible, setVisible] = useState(false)
  return <div>
    <label htmlFor={id} className="input-label">{label}</label>
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 surface-muted"><Icon name="lock" /></span>
      <input id={id} className={cx('input w-full pl-9 pr-9', invalid && 'input-error')} type={visible ? 'text' : 'password'} value={value}
        placeholder={placeholder ?? (autoComplete === 'current-password' ? t('auth.passwordPlaceholder') : undefined)}
        aria-invalid={invalid} autoComplete={autoComplete} disabled={disabled} required={required} minLength={minLength} onChange={event => onChange(event.target.value)} />
      <button type="button" disabled={disabled} onClick={() => setVisible(!visible)} aria-controls={id}
        aria-label={t(visible ? 'auth.hidePassword' : 'auth.showPassword')}
        className="absolute inset-y-0 right-0 flex items-center rounded-md pr-3 transition-colors hover:text-primary-600 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500/40 surface-muted">
        <Icon name={visible ? 'eyeOff' : 'eye'} />
      </button>
    </div>
    {hint && <p className="input-hint">{hint}</p>}
  </div>
}
