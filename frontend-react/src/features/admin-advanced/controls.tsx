import type { ReactNode } from 'react'
import { SearchableSelect, type SearchableSelectProps } from '@/components/common/Select'

export function Select({ label, ...props }: SearchableSelectProps & { label?: ReactNode }) {
  return <div className="w-full">{label && <span className="input-label mb-1.5 block">{label}</span>}<SearchableSelect ariaLabel={props.ariaLabel ?? (typeof label === 'string' ? label : undefined)} {...props} /></div>
}
