import './Toggle.css'
import { cx } from './primitives'

/** Port of components/common/Toggle.vue (class-for-class). */
export function Toggle({ modelValue, onChange, disabled, title, className, onClick, ...rest }: {
  modelValue: boolean
  onChange?: (value: boolean) => void
  disabled?: boolean
  title?: string
  className?: string
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'disabled' | 'title' | 'className'>) {
  return <button type="button" onClick={event => { onClick?.(event); if (!disabled) onChange?.(!modelValue) }} disabled={disabled} aria-disabled={disabled} title={title}
    className={cx('toggle-track relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:focus:ring-offset-dark-800',
      modelValue ? 'bg-primary-600' : 'bg-gray-200 dark:bg-dark-600', className)}
    role="switch" aria-checked={modelValue} {...rest}>
    <span className={cx('pointer-events-none inline-block h-5 w-5 transform rounded-full surface-opaque shadow ring-0 transition duration-200 ease-in-out', modelValue ? 'translate-x-5' : 'translate-x-0')} />
  </button>
}
export default Toggle
