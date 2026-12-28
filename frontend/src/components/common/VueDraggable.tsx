import { useEffect, useRef, type ReactNode } from 'react'

/**
 * Lightweight drop-in for vue-draggable-plus used by the ported groups sort dialog:
 * renders the children list and reorders the bound array through native HTML5 drag events.
 */
export function VueDraggable({ modelValue, onChange, className, children }: {
  modelValue?: unknown[]
  onChange?: (value: unknown[]) => void
  className?: string
  children?: ReactNode
  [key: string]: unknown
}) {
  const ref = useRef<HTMLDivElement>(null)
  const dragIndex = useRef<number | null>(null)
  useEffect(() => {
    const root = ref.current
    if (!root) return
    const items = () => Array.from(root.children) as HTMLElement[]
    const sync = () => items().forEach(item => { item.draggable = true; item.style.cursor = 'grab' })
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(root, { childList: true })
    const onDragStart = (event: DragEvent) => {
      const target = (event.target as HTMLElement | null)?.closest(':scope > *') as HTMLElement | null
      dragIndex.current = target ? items().indexOf(target) : null
    }
    const onDragOver = (event: DragEvent) => event.preventDefault()
    const onDrop = (event: DragEvent) => {
      event.preventDefault()
      const target = (event.target as HTMLElement | null)?.closest(':scope > *') as HTMLElement | null
      const from = dragIndex.current
      const to = target ? items().indexOf(target) : -1
      dragIndex.current = null
      if (!modelValue || !onChange || from == null || to < 0 || from === to) return
      const next = [...modelValue]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      onChange(next)
    }
    root.addEventListener('dragstart', onDragStart)
    root.addEventListener('dragover', onDragOver)
    root.addEventListener('drop', onDrop)
    return () => {
      observer.disconnect()
      root.removeEventListener('dragstart', onDragStart)
      root.removeEventListener('dragover', onDragOver)
      root.removeEventListener('drop', onDrop)
    }
  }, [modelValue, onChange])
  return <div ref={ref} className={className}>{children}</div>
}
export default VueDraggable
