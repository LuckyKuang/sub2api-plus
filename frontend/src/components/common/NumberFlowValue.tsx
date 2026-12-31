import NumberFlow, { useIsSupported, usePrefersReducedMotion, type Format } from '@number-flow/react'
import { useMemo } from 'react'
import { cx } from './primitives'

export interface NumberFlowValueProps {
  value: number
  format?: Format
  prefix?: string
  suffix?: string
  locales?: string
  className?: string
  ariaLabel?: string
}

/**
 * Animated number value powered by @number-flow/react. Falls back to a plain
 * formatted span when the browser (or jsdom tests) cannot animate, and
 * respects prefers-reduced-motion.
 */
export function NumberFlowValue({ value, format, prefix = '', suffix = '', locales, className, ariaLabel }: NumberFlowValueProps) {
  const safe = Number.isFinite(value) ? value : 0
  const supported = useIsSupported()
  const reduced = usePrefersReducedMotion()
  const text = useMemo(() => {
    try {
      return prefix + new Intl.NumberFormat(locales, format).format(safe) + suffix
    } catch {
      return `${prefix}${safe}${suffix}`
    }
  }, [safe, format, prefix, suffix, locales])
  const label = ariaLabel ?? text
  if (!supported) {
    return <span className={cx('tabular-nums', className)} aria-label={ariaLabel} title={label}>{text}</span>
  }
  return <NumberFlow value={safe} format={format} prefix={prefix} suffix={suffix} locales={locales}
    className={cx('tabular-nums', className)} aria-label={ariaLabel} title={label} animated={!reduced} respectMotionPreference />
}
