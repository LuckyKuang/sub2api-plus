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

function formatText(value: number, format: Format | undefined, prefix: string, suffix: string, locales: string | undefined) {
  try {
    return prefix + new Intl.NumberFormat(locales, format).format(value) + suffix
  } catch {
    return `${prefix}${value}${suffix}`
  }
}

function AnimatedValue({ value, format, prefix, suffix, locales, className, ariaLabel }: Required<Pick<NumberFlowValueProps, 'value' | 'prefix' | 'suffix'>> & NumberFlowValueProps) {
  const reduced = usePrefersReducedMotion()
  const text = useMemo(() => formatText(value, format, prefix, suffix, locales), [value, format, prefix, suffix, locales])
  const label = ariaLabel ?? text
  return <NumberFlow value={value} format={format} prefix={prefix} suffix={suffix} locales={locales}
    className={cx('tabular-nums', className)} aria-label={ariaLabel} title={label} animated={!reduced} respectMotionPreference />
}

/**
 * Animated number value powered by @number-flow/react. Falls back to a plain
 * formatted span when the browser (or jsdom tests) cannot animate, and
 * respects prefers-reduced-motion.
 */
export function NumberFlowValue({ value, format, prefix = '', suffix = '', locales, className, ariaLabel }: NumberFlowValueProps) {
  const safe = Number.isFinite(value) ? value : 0
  const supported = useIsSupported()
  const text = useMemo(() => formatText(safe, format, prefix, suffix, locales), [safe, format, prefix, suffix, locales])
  if (!supported) {
    return <span className={cx('tabular-nums', className)} aria-label={ariaLabel} title={ariaLabel ?? text}>{text}</span>
  }
  return <AnimatedValue value={safe} format={format} prefix={prefix} suffix={suffix} locales={locales} className={className} ariaLabel={ariaLabel} />
}
