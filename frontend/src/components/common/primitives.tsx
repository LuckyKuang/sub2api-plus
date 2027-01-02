import { useTranslation } from 'react-i18next'
import { forwardRef, useEffect, useId, useRef, type ButtonHTMLAttributes, type ChangeEvent, type CSSProperties, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react'

export function cx(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(' ')
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
  loading?: boolean
  icon?: ReactNode
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading = false, disabled, icon, children, className, type = 'button', ...props }, ref,
) {
  return <button ref={ref} type={type} disabled={disabled || loading} aria-busy={loading || undefined}
    className={cx('btn', `btn-${variant}`, size !== 'md' && `btn-${size}`, className)} {...props}>
    {loading ? <span aria-hidden="true"><LoadingSpinner size="sm" color={variant === 'primary' || variant === 'danger' ? 'white' : 'primary'} /></span> : icon}
    {children}
  </button>
})

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  icon: ReactNode
  size?: 'sm' | 'md' | 'lg'
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, size = 'md', className, type = 'button', ...props }, ref,
) {
  return <button ref={ref} type={type} aria-label={label} title={label}
    className={cx('surface-control', 'surface-muted', 'inline-flex shrink-0 items-center justify-center transition-colors hover:surface-hover focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500/30', size === 'sm' ? 'h-7 w-7' : size === 'lg' ? 'h-11 w-11' : 'h-9 w-9', className)} {...props}>
    {icon}
  </button>
})

interface FieldProps {
  id?: string
  label?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  required?: boolean
  className?: string
}


export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'prefix'>, FieldProps {
  value?: string | number | null
  onChange?: (value: string) => void
  onValueChange?: (value: string) => void
  prefix?: ReactNode
  suffix?: ReactNode
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { value, onChange, onValueChange, prefix, suffix, label, hint, error, id, className, disabled, required, type = 'text', ...props }, ref,
) {
  const generated = useId()
  const inputId = id || generated
  const hasPrefix = prefix !== null && prefix !== undefined && typeof prefix !== 'boolean'
  const hasSuffix = suffix !== null && suffix !== undefined && typeof suffix !== 'boolean'
  return <div className="w-full">
    {label && <label htmlFor={inputId} className="input-label mb-1.5 block">{label}{required && <span className="text-red-500" aria-hidden="true"> *</span>}</label>}
    <div className="relative">
      {hasPrefix && <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 surface-muted">{prefix}</span>}
      <input ref={ref} id={inputId} type={type} value={value ?? ''} disabled={disabled} required={required}
        aria-invalid={!!error || undefined} aria-describedby={error || hint ? `${inputId}-message` : undefined}
        onChange={event => { onChange?.(event.target.value); onValueChange?.(event.target.value) }}
        className={cx('input w-full transition-all duration-200', hasPrefix && 'pl-11', hasSuffix && 'pr-11', !!error && 'input-error ring-2 ring-red-500/20', disabled && 'cursor-not-allowed opacity-60', className)} {...props} />
      {hasSuffix && <span className="absolute inset-y-0 right-0 flex items-center pr-3 surface-muted">{suffix}</span>}
    </div>
    {error ? <p id={`${inputId}-message`} role="alert" className="input-error-text mt-1.5">{error}</p>
      : hint ? <p id={`${inputId}-message`} className="input-hint mt-1.5">{hint}</p> : null}
  </div>
})

export interface TextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value'>, FieldProps {
  value?: string | null
  onChange?: (value: string) => void
  onValueChange?: (value: string) => void
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { value, onChange, onValueChange, label, hint, error, id, className, disabled, required, rows = 3, ...props }, ref,
) {
  const generated = useId()
  const inputId = id || generated
  return <div className="w-full">
    {label && <label htmlFor={inputId} className="input-label mb-1.5 block">{label}{required && <span className="text-red-500" aria-hidden="true"> *</span>}</label>}
    <textarea ref={ref} id={inputId} value={value ?? ''} rows={rows} disabled={disabled} required={required}
      aria-invalid={!!error || undefined} aria-describedby={error || hint ? `${inputId}-message` : undefined}
      onChange={event => { onChange?.(event.target.value); onValueChange?.(event.target.value) }}
      className={cx('input w-full min-h-[80px] resize-y transition-all duration-200', !!error && 'input-error ring-2 ring-red-500/20', disabled && 'cursor-not-allowed surface-inset opacity-60', className)} {...props} />
    {error ? <p id={`${inputId}-message`} role="alert" className="input-error-text mt-1.5">{error}</p>
      : hint ? <p id={`${inputId}-message`} className="input-hint mt-1.5">{hint}</p> : null}
  </div>
})

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange'> {
  label?: ReactNode
  indeterminate?: boolean
  onChange?: (checked: boolean, event: ChangeEvent<HTMLInputElement>) => void
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, indeterminate = false, onChange, id, className, disabled, ...props }, ref,
) {
  const generated = useId()
  const inputId = id || generated
  const innerRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => { if (innerRef.current) innerRef.current.indeterminate = indeterminate }, [indeterminate])
  return <label htmlFor={inputId} className={cx('flex items-center gap-2 text-sm', disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer', className)}>
    <input ref={element => { innerRef.current = element; if (typeof ref === 'function') ref(element); else if (ref) ref.current = element }}
      id={inputId} type="checkbox" disabled={disabled} onChange={event => onChange?.(event.target.checked, event)}
      className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500 dark:border-dark-600 dark:bg-dark-800" {...props} />
    {label && <span>{label}</span>}
  </label>
})

export interface RadioProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange'> {
  label?: ReactNode
  onChange?: (checked: boolean, event: ChangeEvent<HTMLInputElement>) => void
}

export const Radio = forwardRef<HTMLInputElement, RadioProps>(function Radio(
  { label, onChange, id, className, disabled, ...props }, ref,
) {
  const generated = useId()
  const inputId = id || generated
  return <label htmlFor={inputId} className={cx('flex items-center gap-2 text-sm', disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer', className)}>
    <input ref={ref} id={inputId} type="radio" disabled={disabled} onChange={event => onChange?.(event.target.checked, event)}
      className="h-4 w-4 border-gray-300 text-primary-600 focus:ring-primary-500 dark:border-dark-600 dark:bg-dark-800" {...props} />
    {label && <span>{label}</span>}
  </label>
})

export interface RadioGroupProps extends FieldProps {
  value?: string | number
  options: Array<{ value: string | number; label: ReactNode; disabled?: boolean }>
  onChange?: (value: string | number) => void
  name?: string
}

export function RadioGroup({ value, options, onChange, name, label, hint, error, id, className }: RadioGroupProps) {
  const generated = useId()
  const groupName = name || generated
  return <fieldset className={cx('w-full', className)} aria-describedby={error || hint ? `${id || generated}-message` : undefined} aria-invalid={!!error || undefined}>
    {label && <legend className="input-label mb-1.5 block">{label}</legend>}
    <div className="flex flex-wrap gap-4">{options.map(option => <Radio key={option.value} name={groupName} label={option.label}
      value={option.value} checked={value === option.value} disabled={option.disabled}
      onChange={checked => { if (checked) onChange?.(option.value) }} />)}</div>
    {error ? <p id={`${id || generated}-message`} role="alert" className="input-error-text mt-1.5">{error}</p>
      : hint ? <p id={`${id || generated}-message`} className="input-hint mt-1.5">{hint}</p> : null}
  </fieldset>
}

export interface SwitchProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'children'> {
  checked: boolean
  onChange?: (checked: boolean) => void
  label?: string
}

export const Switch = forwardRef<HTMLButtonElement, SwitchProps>(function Switch(
  { checked, onChange, label, disabled, className, ...props }, ref,
) {
  return <button ref={ref} type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
    onClick={() => onChange?.(!checked)}
    className={cx('toggle-track relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors focus:outline-hidden focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50', checked ? 'bg-primary-600' : 'bg-gray-200 dark:bg-dark-600', className)} {...props}>
    <span aria-hidden="true" className={cx('pointer-events-none inline-block h-5 w-5 rounded-full surface-opaque shadow transition duration-200', checked ? 'translate-x-5' : 'translate-x-0')} />
  </button>
})

export interface BadgeProps { children: ReactNode; tone?: 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'neutral'; className?: string }
export function Badge({ children, tone = 'neutral', className }: BadgeProps) {
  return <span className={cx('badge', `badge-${tone}`, className)}>{children}</span>
}

export interface TagProps extends BadgeProps { onRemove?: () => void; removeLabel?: string }
export function Tag({ children, tone = 'neutral', onRemove, removeLabel = 'Remove', className }: TagProps) {
  return <span className={cx('badge badge-tag', `badge-${tone}`, className)}>{children}
    {onRemove && <button type="button" onClick={onRemove} aria-label={removeLabel} className="ml-1 rounded-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500/50">×</button>}
  </span>
}

export function EmptyState({ icon, title = 'No data', description, action, size = 'md', className }: {
  icon?: ReactNode; title?: ReactNode; description?: ReactNode; action?: ReactNode; size?: 'sm' | 'md' | 'lg'; className?: string
}) {
  return <div className={cx('empty-state w-full', size !== 'md' && `empty-state--${size}`, className)}>
    <div className={cx('surface-subcard flex items-center justify-center', size === 'sm' ? 'mb-3 h-11 w-11 rounded-lg' : size === 'lg' ? 'mb-5 h-16 w-16 rounded-xl' : 'mb-4 h-14 w-14 rounded-xl')}>
      {icon != null ? <span className={cx('empty-state-icon', size === 'sm' ? 'h-5 w-5' : size === 'lg' ? 'h-8 w-8' : 'h-7 w-7')} aria-hidden="true">{icon}</span>
        : <svg className={cx('empty-state-icon', size === 'sm' ? 'h-5 w-5' : size === 'lg' ? 'h-8 w-8' : 'h-7 w-7')} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4" />
        </svg>}
    </div>
    <h3 className="empty-state-title">{title}</h3>
    {description && <p className="empty-state-description">{description}</p>}
    {action && <div className={size === 'sm' ? 'mt-4' : 'mt-5'}>{action}</div>}
  </div>
}

export function Skeleton({ width = '100%', height, variant = 'rect', className, style }: {
  width?: string | number; height?: string | number; variant?: 'rect' | 'circle' | 'text'; className?: string; style?: CSSProperties
}) {
  return <span aria-hidden="true" className={cx('animate-pulse surface-inset block', variant === 'circle' ? 'rounded-full' : 'rounded-lg', className)}
    style={{ width, height: height ?? (variant === 'text' ? '1em' : undefined), marginTop: variant === 'text' && height === undefined ? '0.25em' : undefined, marginBottom: variant === 'text' && height === undefined ? '0.25em' : undefined, ...style }} />
}

export function LoadingSpinner({ size = 'md', color = 'primary', label: labelProp, className }: {
  size?: 'sm' | 'md' | 'lg' | 'xl'; color?: 'primary' | 'secondary' | 'white' | 'gray'; label?: string; className?: string
}) {
  const { t } = useTranslation()
  const label = labelProp ?? t('common.loading', { defaultValue: 'Loading' })
  return <span role="status" aria-label={label} className={cx('spinner animate-spin inline-block rounded-full border-solid border-current border-r-transparent', size === 'sm' ? 'h-4 w-4 border-2' : size === 'lg' ? 'h-12 w-12 border-[3px]' : size === 'xl' ? 'h-16 w-16 border-4' : 'h-8 w-8 border-2', color === 'white' ? 'text-white' : color === 'primary' ? 'text-primary-500' : 'surface-muted', className)}><span className="sr-only">{label}</span></span>
}

export function ErrorState({ title = 'Something went wrong', message = 'Please try again.', onRetry, retryLabel = 'Retry', className }: {
  title?: ReactNode; message?: ReactNode; onRetry?: () => void; retryLabel?: ReactNode; className?: string
}) {
  return <div role="alert" className={cx('surface-card rounded-xl p-6 text-center', className)}>
    <p className="font-medium text-red-600 dark:text-red-400">{title}</p>
    <p className="mt-1 text-sm surface-muted">{message}</p>
    {onRetry && <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>{retryLabel}</Button>}
  </div>
}
