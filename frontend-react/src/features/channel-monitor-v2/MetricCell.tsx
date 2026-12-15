/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// @ts-nocheck
// Ported 1:1 from frontend/src/features/channel-monitor-v2/MetricCell.vue
import { useSetup, computed, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { HealthState } from '@/api/channelMonitorV2'

interface Props {
  label: string
  value: string
  detail: string
  state?: HealthState
  /** Exact numeric tooltip (e.g. uncompacted RPM/TPM). */
  title?: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MetricCell(props: Props) {
  const $s = useSetup((props: Props) => {


    /** Split "AVG 475ms · P90 800ms" into chips so nothing is ellipsized. */
    const detailParts = computed(() => {
      const raw = (props.detail || '').trim()
      if (!raw || raw === '-') return []
      return raw
        .split(/\s*[·|]\s*/)
        .map((part) => part.trim())
        .filter(Boolean)
    })

    const missingValue = computed(() => {
      const value = (props.value || '').trim()
      return value === '' || value === '-' || value === '—'
    })

    const resolvedState = computed(() => (missingValue.value ? undefined : props.state))

    const stateClass = computed(() => {
      if (!resolvedState.value) return missingValue.value ? 'surface-muted' : 'text-gray-900 dark:text-white'
      if (resolvedState.value === 'healthy') return 'text-emerald-600 dark:text-emerald-400'
      if (resolvedState.value === 'warning') return 'text-amber-600 dark:text-amber-400'
      if (resolvedState.value === 'critical') return 'text-red-600 dark:text-red-400'
      return 'surface-muted'
    })

    const dotClass = computed(() => {
      if (resolvedState.value === 'healthy') return 'bg-emerald-500'
      if (resolvedState.value === 'warning') return 'bg-amber-500'
      if (resolvedState.value === 'critical') return 'bg-red-500'
      return 'bg-gray-300 dark:bg-dark-400'
    })

    return { dotClass, resolvedState, stateClass, detailParts }
  }, props)
  const { dotClass, resolvedState, stateClass, detailParts } = $s
  return (
    <>
      <div className={cls("stat-card !min-h-[6.5rem] !p-4", props.className)} title={props.title || undefined}>
              {resolvedState.value ? <div className={cls("console-data-mark mt-1 h-2 w-2 shrink-0 rounded-full", dotClass.value)} aria-hidden="true"></div> : null}
              <div className="min-w-0 flex-1">
                <span className="stat-label text-[10px] font-bold uppercase tracking-wider surface-muted">{props.label}</span>
                <strong className={cls("stat-value mt-1 block overflow-visible text-xl tabular-nums leading-tight !text-clip !whitespace-normal", stateClass.value)}>{props.value}</strong>
                {detailParts.value.length > 1 ? <div className="mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] leading-snug surface-muted">
                    {vFor(detailParts.value, (part, index) => (<span className="whitespace-nowrap tabular-nums" key={`${index}:${part}`}>{part}</span>))}
                  </div> : props.detail ? <small className="mt-1.5 block text-[11px] leading-snug surface-muted">{props.detail}</small> : null}
              </div>
            </div>
    </>
  )
}
