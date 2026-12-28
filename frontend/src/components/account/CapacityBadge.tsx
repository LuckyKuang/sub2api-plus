import type { ReactNode } from 'react'

/** Port of components/account/CapacityBadge.vue. */
export function CapacityBadge({ colorClass, tooltip, current, max, suffix, children }: {
  colorClass: string; tooltip?: string; current: string | number; max: string | number; suffix?: string; children?: ReactNode
}) {
  return <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-px text-[10px] font-medium leading-tight ${colorClass}`} title={tooltip}>
    {children}
    <span className="font-mono">{current}</span>
    <span className="surface-muted">/</span>
    <span className="font-mono">{max}</span>
    {suffix && <span className="text-[9px] opacity-60">{suffix}</span>}
  </span>
}
export default CapacityBadge
