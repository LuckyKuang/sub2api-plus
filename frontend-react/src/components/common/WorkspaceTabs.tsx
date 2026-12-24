import { useRef, type KeyboardEvent } from 'react'
import { cx } from './primitives'

export interface WorkspaceTab<T extends string = string> { value: T; label: string; panelId?: string; disabled?: boolean }

/** Port of components/common/WorkspaceTabs.vue (class-for-class). */
export function WorkspaceTabs<T extends string>({ value, tabs, label, embedded = false, className, onChange }: {
  value: T
  tabs: WorkspaceTab<T>[]
  label: string
  /** Render inside a parent card instead of as its own card. */
  embedded?: boolean
  className?: string
  onChange?: (value: T) => void
}) {
  const navigation = useRef<HTMLDivElement>(null)
  const navigate = (event: KeyboardEvent<HTMLButtonElement>, current: T) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const enabled = tabs.filter(tab => !tab.disabled)
    const index = enabled.findIndex(tab => tab.value === current)
    let next: number
    switch (event.key) {
      case 'ArrowRight': next = (index + 1) % enabled.length; break
      case 'ArrowLeft': next = (index - 1 + enabled.length) % enabled.length; break
      case 'Home': next = 0; break
      case 'End': next = enabled.length - 1; break
      default: return
    }
    if (!enabled.length) return
    event.preventDefault()
    onChange?.(enabled[next]!.value)
    window.requestAnimationFrame(() => navigation.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')[next]?.focus())
  }
  return <div ref={navigation} className={cx(embedded ? 'workspace-tabs workspace-tabs--embedded workspace-fixed' : 'card workspace-tabs workspace-fixed', className)} role="tablist" aria-label={label}>
    {tabs.map(tab => <button key={tab.value} type="button" role="tab" className="workspace-tab" aria-selected={value === tab.value}
      aria-controls={tab.panelId} disabled={tab.disabled} tabIndex={value === tab.value ? 0 : -1}
      onClick={() => onChange?.(tab.value)} onKeyDown={event => navigate(event, tab.value)}>{tab.label}</button>)}
  </div>
}
export default WorkspaceTabs
